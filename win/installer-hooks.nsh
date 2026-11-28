; Remove the scheduled login task created by WEIGUANG.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    ReadEnvStr $R9 USERNAME
    nsExec::Exec 'schtasks /Delete /F /TN "${PRODUCTNAME} ($R9)"'
    Pop $R9
  ${EndIf}
!macroend
