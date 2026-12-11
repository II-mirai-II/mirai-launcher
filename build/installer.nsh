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
