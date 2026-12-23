; Add only the destination page to the per-user installer. Silent installs skip it.
!ifndef BUILD_UNINSTALLER
  !include MUI2.nsh
  !include FileFunc.nsh
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE checkDestination
  !insertmacro MUI_PAGE_DIRECTORY

  Function checkDestination
    ; Uninstall removes the whole directory. Only reuse Clippet's own folder.
    ReadRegStr $0 HKCU "Software\${APP_GUID}" "InstallLocation"
    StrCmp $INSTDIR $0 done
    ${DirState} "$INSTDIR" $2
    StrCmp $2 1 0 done
    MessageBox MB_ICONEXCLAMATION|MB_OK "Choose an empty folder for Clippet."
    Abort
    done:
  FunctionEnd
!endif
