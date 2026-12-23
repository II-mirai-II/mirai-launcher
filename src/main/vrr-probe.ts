/**
 * Pergunta ao driver de vídeo sobre a taxa de atualização variável (G-Sync e FreeSync) do monitor principal.
 * Só leitura: nada aqui muda o driver. Quem interpreta a resposta é readVrrProbe (src/shared/display.ts).
 *
 *  - NVIDIA (nvapi64.dll): NvAPI_Disp_GetVRRInfo, NvAPI_DISP_GetMonitorCapabilities e a opção global "VRR_MODE"
 *    (desligado, só tela cheia, tela cheia e janela). Ids e estruturas do repositório público NVIDIA/nvapi.
 *  - AMD (atiadlxx.dll): ADL2_Display_FreeSync_Cap e ADL2_Display_FreeSyncState_Get. Estruturas do repositório
 *    público GPUOpen-LibrariesAndSDKs/display-library.
 *  - EDID do monitor (registro do Windows): nome e faixa do FreeSync.
 *
 * Roda num PowerShell à parte, como a leitura da placa de vídeo: se um driver estranho derrubar a chamada, o launcher
 * continua e o estado fica "desconhecido". O C# é o 5, o do PowerShell que vem no Windows.
 */
export const VRR_PROBE_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class MiraiVrr {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct DisplayDevice {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Text;
    public int Flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Id;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Key;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplayDevicesW(string device, uint index, ref DisplayDevice info, uint flags);

  public static string Device = "", Adapter = "", AdapterId = "", Monitor = "";
  public static Dictionary<string, object> Out = new Dictionary<string, object>();

  public static bool FindPrimary() {
    for (uint i = 0; ; i++) {
      DisplayDevice d = new DisplayDevice(); d.cb = Marshal.SizeOf(typeof(DisplayDevice));
      if (!EnumDisplayDevicesW(null, i, ref d, 0)) return false;
      if ((d.Flags & 5) != 5) continue; // ligado à área de trabalho + principal
      DisplayDevice m = new DisplayDevice(); m.cb = d.cb;
      EnumDisplayDevicesW(d.Name, 0, ref m, 1); // 1 = caminho de interface (traz a instância do registro)
      Device = d.Name; Adapter = d.Text; AdapterId = d.Id; Monitor = m.Id ?? "";
      return true;
    }
  }

  // ---------------------------------------------------------------- NVIDIA
  [DllImport("nvapi64.dll", EntryPoint = "nvapi_QueryInterface", CallingConvention = CallingConvention.Cdecl)] static extern IntPtr Query(uint id);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int NvVoid();
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int NvName([MarshalAs(UnmanagedType.LPStr)] string name, out uint id);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int NvStruct(uint id, IntPtr data);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int NvOut(out IntPtr handle);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int NvOne(IntPtr session);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int NvBase(IntPtr session, out IntPtr profile);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int NvSetting(IntPtr session, IntPtr profile, uint id, IntPtr data);
  static T Nv<T>(uint id) where T : class {
    IntPtr p = Query(id);
    if (p == IntPtr.Zero) throw new Exception("nvapi " + id.ToString("x"));
    return Marshal.GetDelegateForFunctionPointer(p, typeof(T)) as T;
  }
  static IntPtr Block(int size, int version) {
    IntPtr p = Marshal.AllocHGlobal(size + 256);
    Marshal.Copy(new byte[size + 256], 0, p, size + 256);
    Marshal.WriteInt32(p, size | (version << 16));
    return p;
  }
  public static void Nvidia() {
    if (Nv<NvVoid>(0x0150E828)() != 0) return;
    uint id;
    if (Nv<NvName>(0xAE457190)(Device, out id) != 0) return;
    try { IntPtr v = Block(24, 1); if (Nv<NvStruct>(0xDF8FDA57)(id, v) == 0) Out["nvVrr"] = Marshal.ReadInt32(v, 4) & 31; } catch { }
    try {
      IntPtr c = Block(68, 1); Marshal.WriteInt16(c, 4, 68); Marshal.WriteInt32(c, 8, 0x1002);
      if (Nv<NvStruct>(0x3B05C7E1)(id, c) == 0 && (Marshal.ReadByte(c, 16) & 1) == 1) Out["nvCaps"] = (int)Marshal.ReadByte(c, 17);
    } catch { }
    try {
      IntPtr s, b;
      if (Nv<NvOut>(0x0694D52E)(out s) != 0) return;
      try {
        if (Nv<NvOne>(0x375DBD6B)(s) == 0 && Nv<NvBase>(0xDA8466A0)(s, out b) == 0) {
          IntPtr v = Block(12320, 1);
          if (Nv<NvSetting>(0x73BF8338)(s, b, 0x1194F158, v) == 0) Out["nvMode"] = Marshal.ReadInt32(v, 8220);
        }
      } finally { Nv<NvOne>(0xDAD9CFF8)(s); }
    } catch { }
  }

  // ---------------------------------------------------------------- AMD
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr AdlAlloc(int size);
  [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)] static extern int ADL2_Main_Control_Create(AdlAlloc alloc, int connectedOnly, out IntPtr context);
  [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)] static extern int ADL2_Adapter_NumberOfAdapters_Get(IntPtr context, out int count);
  [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)] static extern int ADL2_Adapter_AdapterInfo_Get(IntPtr context, IntPtr list, int size);
  [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)] static extern int ADL2_Display_DisplayInfo_Get(IntPtr context, int adapter, out int count, out IntPtr list, int detect);
  [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)] static extern int ADL2_Display_FreeSync_Cap(IntPtr context, int adapter, int display, IntPtr caps);
  [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)] static extern int ADL2_Display_FreeSyncState_Get(IntPtr context, int adapter, int display, out int current, out int normal, out int min, out int max);
  static readonly AdlAlloc Alloc = delegate(int size) { return Marshal.AllocHGlobal(size); };
  public static void Amd() {
    const int ADAPTER = 1572, DISPLAY = 552; // sizeof(AdapterInfo) e sizeof(ADLDisplayInfo)
    IntPtr ctx; int n;
    if (ADL2_Main_Control_Create(Alloc, 1, out ctx) != 0) return;
    if (ADL2_Adapter_NumberOfAdapters_Get(ctx, out n) != 0 || n <= 0 || n > 64) return;
    IntPtr list = Marshal.AllocHGlobal(ADAPTER * n); Marshal.Copy(new byte[ADAPTER * n], 0, list, ADAPTER * n);
    for (int i = 0; i < n; i++) Marshal.WriteInt32(list, i * ADAPTER, ADAPTER);
    if (ADL2_Adapter_AdapterInfo_Get(ctx, list, ADAPTER * n) != 0) return;
    for (int i = 0; i < n; i++) {
      IntPtr a = new IntPtr(list.ToInt64() + i * ADAPTER);
      if (Marshal.PtrToStringAnsi(new IntPtr(a.ToInt64() + 536)) != Device) continue;
      int adapter = Marshal.ReadInt32(a, 4), count; IntPtr displays;
      if (ADL2_Display_DisplayInfo_Get(ctx, adapter, out count, out displays, 0) != 0) continue;
      for (int k = 0; k < count; k++) {
        IntPtr d = new IntPtr(displays.ToInt64() + k * DISPLAY);
        if (Marshal.ReadInt32(d, 8) != adapter || (Marshal.ReadInt32(d, 548) & 3) != 3) continue; // conectado e em uso
        int display = Marshal.ReadInt32(d, 0);
        IntPtr caps = Marshal.AllocHGlobal(64); Marshal.Copy(new byte[64], 0, caps, 64);
        if (ADL2_Display_FreeSync_Cap(ctx, adapter, display, caps) != 0) { Out["amdCaps"] = 0; return; }
        Out["amdCaps"] = Marshal.ReadInt32(caps, 0);
        int current, normal, min, max;
        if (ADL2_Display_FreeSyncState_Get(ctx, adapter, display, out current, out normal, out min, out max) == 0) Out["amdState"] = current;
        return;
      }
    }
  }
}
'@
if ([MiraiVrr]::FindPrimary()) {
  $o = [MiraiVrr]::Out
  $o['adapter'] = [MiraiVrr]::Adapter
  $o['pci'] = [MiraiVrr]::AdapterId
  $p = [MiraiVrr]::Monitor.Split('#')
  if ($p.Length -ge 3) {
    $o['monitor'] = $p[1]
    try {
      $e = (Get-ItemProperty -LiteralPath ('HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\DISPLAY\\' + $p[1] + '\\' + $p[2] + '\\Device Parameters')).EDID
      if ($e) { $o['edid'] = -join ($e | ForEach-Object { $_.ToString('x2') }) }
    } catch { }
  }
  try {
    if ($o['pci'] -match 'VEN_10DE') { [MiraiVrr]::Nvidia() } elseif ($o['pci'] -match 'VEN_1002') { [MiraiVrr]::Amd() }
  } catch { $o['error'] = $_.Exception.Message }
  $o | ConvertTo-Json -Compress
}
`
