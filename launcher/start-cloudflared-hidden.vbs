' Launches this machine's Cloudflare Tunnel (see CLOUDFLARE_APP_URL in
' apps/server/.env) with no visible console window, pointed explicitly at
' the known-good config via --config
' so it can't silently fall back to the broken config.yml the Windows
' service wrapper kept resetting (see launcher/README or project history —
' `cloudflared service install` regenerated an empty stub config.yml next
' to the binary on every start, discarding the tunnel id/credentials/
' ingress rules; this bypasses that entirely instead of fighting it).
Dim objShell, cloudflaredExe, configPath
cloudflaredExe = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
configPath = "C:\Users\azizf\.cloudflared\config.yml"

Set objShell = CreateObject("WScript.Shell")
objShell.Run """" & cloudflaredExe & """ --config """ & configPath & """ tunnel run", 0, False
