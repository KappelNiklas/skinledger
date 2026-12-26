; Nach dem Deinstallieren soll nichts in Windows auf das gelöschte Programm zeigen.
; Bei einem Update läuft das alte Deinstallationsprogramm auch, dann bleibt alles, wie es ist.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "de.skinledger.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "de.skinledger.app"
    DeleteRegKey HKCU "Software\Classes\skinledger"
    ; Hier liegen die geladenen Installer, jeder über 100 MB.
    RMDir /r "$LOCALAPPDATA\skinledger-updater"
  ${endIf}
!macroend
