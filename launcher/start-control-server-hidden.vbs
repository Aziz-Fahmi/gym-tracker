' Launches the Gym Tracker control server with no visible console window.
' Used by a Windows Startup shortcut so it's always running whenever you're
' logged in, regardless of whether you've opened Gym Tracker.exe.
Dim fso, scriptDir, nodeScript
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
nodeScript = scriptDir & "\control-server.js"

Set objShell = CreateObject("WScript.Shell")
objShell.Run "node.exe """ & nodeScript & """", 0, False
