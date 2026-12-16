; ---------- Log do instalador ----------
; Numa atualização, o launcher passa --mirai-log=<arquivo> (src/main/updater.ts): o instalador anota ali o que
; fez, inclusive se conseguiu reabrir o launcher no fim. Sem o parâmetro (instalação manual), não anota nada.
!macro miraiLog TEXT
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  Push $R6
  Push $R7
  Push $R8
  ${StdUtils.GetParameter} $R8 "mirai-log" ""
  ${if} $R8 != ""
    ${GetTime} "" "L" $R0 $R1 $R2 $R3 $R4 $R5 $R6
    ClearErrors
    FileOpen $R7 $R8 a
    ${ifNot} ${Errors}
      FileSeek $R7 0 END
      FileWrite $R7 "[$R2-$R1-$R0 $R4:$R5:$R6] ${VERSION}: ${TEXT}$\r$\n"
      FileClose $R7
    ${endIf}
  ${endIf}
  Pop $R8
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
!macroend

!macro customInit
  !insertmacro miraiLog "instalador aberto"
!macroend

; Texto da janela de progresso enquanto o launcher novo abre (depois dos idiomas carregados: customHeader).
!macro customHeader
  !ifndef BUILD_UNINSTALLER
    LangString miraiOpening 1033 "Opening Mirai Launcher..."
    LangString miraiOpening 1046 "Abrindo o Mirai Launcher..."
  !endif
!macroend

!macro customInstall
  !insertmacro miraiLog "arquivos instalados em $INSTDIR"
  ; Atualização visível: com a barra cheia, abre o launcher novo já aqui, com o aviso na janela. O Windows pode
  ; levar alguns segundos conferindo o .exe novo antes de abri-lo: a janela fica até ele abrir.
  ${if} ${isUpdated}
  ${andIfNot} ${Silent}
    SetDetailsPrint textonly
    DetailPrint "$(miraiOpening)"
    !insertmacro miraiLog "abrindo o launcher ($launchLink)"
    Call StartApp
    !insertmacro miraiLog "launcher aberto ($0)"
  ${endIf}
!macroend

; ---------- Página final ----------
; Instalação nova: a página final de sempre, com "Executar o Mirai Launcher".
; Atualização chamada pelo launcher (--updated, sem /S): as páginas de escolha já foram puladas e só apareceu a
; barra de progresso; o launcher novo já foi aberto no fim dela (customInstall, como o usuário, mesmo que o
; instalador rode como administrador), então a página final é pulada e o instalador fecha. Nenhum clique.
; (No modo silencioso /S, usado pelas versões até 2.4.x ao atualizar, quem reabre é o installSection.nsh.)
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function miraiFinishPre
    ${if} ${isUpdated}
      Abort
    ${endif}
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_PRE miraiFinishPre
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !insertmacro MUI_PAGE_FINISH
!macroend

; ---------- Desinstalação ----------
; Desinstalação limpa: além do programa, remove tudo o que o launcher grava no perfil do usuário
; (instâncias, Minecraft, Java, skins, configurações e caches).
; Numa atualização, o instalador novo roda o desinstalador antigo com --updated: nesse caso nada é apagado.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    SetShellVarContext current
    RMDir /r "$APPDATA\MiraiLauncher"
    RMDir /r "$APPDATA\Mirai Launcher"
    RMDir /r "$LOCALAPPDATA\mirai-launcher-updater"
    ; Nome antigo ("Mirai Mine Launcher"), caso algo tenha sobrado.
    RMDir /r "$APPDATA\MiraiMineLauncher"
    RMDir /r "$APPDATA\Mirai Mine Launcher"
    RMDir /r "$LOCALAPPDATA\mirai-mine-launcher-updater"
  ${endIf}
!macroend
