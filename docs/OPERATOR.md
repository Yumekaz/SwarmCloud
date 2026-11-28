# SwarmCloud v1.0.0 release candidate

## Install on another computer

Use Windows 11 x64 or Ubuntu 24.04 x64. Install Node.js 22.20 or newer with npm, Git, Go 1.24 or newer, and Corepack. OpenSSL is required for LAN mode. First installation needs internet access to fetch the pinned broker source, npm packages and Go dependencies. Keep the extracted ZIP on a writable local filesystem and use a regular user account. Stop a previous instance before updating the same installation.

Extract the release ZIP and open a terminal in the extracted directory. Check its SHA-256 against the sibling checksum file supplied with the release. On Windows use Get-FileHash FILE -Algorithm SHA256. On Linux use sha256sum -c FILE.sha256 from the directory containing both files.

~~~powershell
.\swarmcloud.ps1 install
.\swarmcloud.ps1 doctor
.\swarmcloud.ps1 start
~~~

~~~sh
sh ./swarmcloud.sh install
sh ./swarmcloud.sh doctor
sh ./swarmcloud.sh start
~~~

If PowerShell policy blocks scripts, run node backend/local.mjs install, doctor or start from the package directory. Set SWARMCLOUD_GO or SWARMCLOUD_OPENSSL to the executable's full path when it is not on PATH. The installer builds Next.js and the pinned Wasimoff broker and checks the supported WASM modules against their expected hashes.

## Operate the workspace

Open the operator URL printed in the terminal, normally [the loopback workspace](http://127.0.0.1:3000/workspace/live). Open the operator key file shown at startup and paste its contents into **Operator key**. Keep that file and the SQLite database private. The default runtime and data folder is frontend/.live. SWARMCLOUD_DATA_DIR overrides the data folder and accepts an absolute path. Use the same setting for start, backup and restart.

Create a cluster in **Live → Network**, then create one invite per worker. For a quick check on the host, open the local invite in a separate tab, choose one slot, grant consent and start sharing. Run the reference task. The result should be **38.57884543**. The Workloads, Activity, and Performance pages then show confirmed compute and publication history. Rehearsal is a browser-only simulation.

### Archive a cluster and keep its results

The workstation allows eight active clusters. Finish or cancel the cluster’s workload and ask sharing devices to pause or stop. Select the cluster, open **Workspace actions → Archive cluster**, and confirm. This frees an active slot and revokes device access and outstanding invitations. Choose the cluster from the **Archived** group to view its preserved history and download completed results. An archived cluster is read-only.

Workload history retains the latest 12 runs per cluster. Once it is full, starting another workload removes the oldest run and its stored result. In **Workloads**, select a completed run and choose **Export run (.zip)** for its PNG or simulation JSON along with its timing and assignment data. Use these archives for records you want to retain.

## Invite LAN workers

1. Stop the loopback server. Connect the operator and guests to the same trusted network. Start PowerShell with .\swarmcloud.ps1 lan or use sh ./swarmcloud.sh lan on Linux. If more than one private IPv4 address is available, use lan --list and supply the address of the interface shared with your guests.
2. The terminal prints the HTTPS guest address and public CA certificate path and SHA-256 fingerprint. Copy only the public swarmcloud-ca.crt file to devices you control, verify its fingerprint, and trust that CA for TLS using the device's certificate controls. Follow your organization's rules for managed devices. Keep the CA and gateway private keys strictly on the host. For a manually installed certificate on iOS or iPadOS, enable TLS trust for the matching root. [Apple trust instructions](https://support.apple.com/en-us/102390) · [Android certificate settings](https://support.google.com/pixelphone/answer/2844832?hl=en)
3. On the laptop, open the printed loopback operator workspace and create a QR invitation. On an admitted device, scan the QR or open the HTTPS link, choose a name, consent and start sharing. The link is single-use and expires after ten minutes. The guest interface is bound to the selected LAN address on TCP 3443. The operator listener and broker stay on loopback.
4. If the connection times out, check the chosen interface, the TCP 3443 inbound rule for the trusted subnet and the Wi-Fi router's client-isolation setting. Apply a restricted inbound rule in the active firewall as needed. Keep the firewall enabled. On Windows with a third-party firewall, configure the firewall that actually controls incoming traffic. [Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/configure)

The host IP is part of the certificate. If it changes, restart LAN mode, check the new fingerprint and issue fresh invites. A renewed leaf can reuse the same CA when its key matches and the CA has enough lifetime left. The terminal calls out a replacement CA. Remove the SwarmCloud CA from guest devices that no longer need it.

## Stop, restart and recover

Run the operator launcher in the foreground. Stop it with Ctrl+C and wait for the prompt to return. The gateway stops accepting new work, checkpoints active jobs, closes worker connections and terminates its broker processes. If shutdown runs past its deadline, the next startup recovers committed results from SQLite. Start again with the same data directory. Workers must explicitly opt in again following a gateway restart. An expired recovery window can require resubmission.

The gateway claims a SQLite writer lock per data directory. If a duplicate instance reports that the directory is in use, stop the other instance or select a different directory. After a hard kill the OS releases the lock. If running it under an existing supervisor, launch node backend/local.mjs start with the intended working directory and environment, use a normal termination signal, allow at least ten seconds to stop and configure the supervisor to clean up the whole process tree on forced stops. Foreground operation requires no supervisor setup. A forced kill outside a supervisor can leave a broker child running until it is cleaned up.

## Back up or move to a new installation

Use the backup command while running or after shutdown. It takes a consistent SQLite snapshot, verifies it and refuses to replace a backup of the same name. Choose an existing backup parent folder on a filesystem that supports hard links, such as NTFS or ext4. Keep the snapshot private since it contains workload records and hashed credentials.

~~~powershell
.\swarmcloud.ps1 backup .\swarmcloud-backup.sqlite
.\swarmcloud.ps1 restore .\swarmcloud-backup.sqlite .\restored-data
$env:SWARMCLOUD_DATA_DIR = (Resolve-Path .\restored-data).Path
.\swarmcloud.ps1 start
~~~

~~~sh
sh ./swarmcloud.sh backup ./swarmcloud-backup.sqlite
sh ./swarmcloud.sh restore ./swarmcloud-backup.sqlite ./restored-data
SWARMCLOUD_DATA_DIR="$PWD/restored-data" sh ./swarmcloud.sh start
~~~

Stop the original gateway before starting a restored one on the same port. Restore always creates a new directory, verifies SQLite and invalidates old sessions and invites. It preserves cluster and workload data. The restored gateway creates a new operator key and guests need fresh invitations. The source data and original snapshot remain available. TLS trust material, browser-local SwarmCraft edits, and private benchmark scratch files are outside the SQLite backup. The release includes the sanitized benchmark archive separately.

### Confirm a handover on a second computer

Start with the release ZIP and its checksum. Follow the install and start commands above with a fresh data directory. Run the reference task in two tabs, then complete a small Mandelbrot render and export its run ZIP. Confirm the ZIP contains `image.png` and `timings.json`. Pause the worker and archive the cluster. Create a backup, restore it to a new folder, and confirm that the archived result is still downloadable after signing in with the restored installation’s new operator key. Record the release commit, OS, browser, result, and any step that needed help. This workflow uses one physical computer and loopback. Use the LAN procedure separately when another device is available.

## Troubleshoot and maintain

| Symptom | Action |
| --- | --- |
| A tool or build artifact is missing | Run doctor, correct the named prerequisite, then rerun install. On a network with approved TLS inspection, use Windows' trusted CA with NODE_OPTIONS=--use-system-ca. |
| Port already in use | Stop the process that legitimately owns the listener, or select a different loopback origin with SWARMCLOUD_ORIGIN. Restart LAN mode when switching environments. |
| Browser reports an untrusted certificate | Check the IP and SHA-256 fingerprint printed by LAN mode. Trust only the expected CA using the guest device settings. |
| QR opens but sharing never starts | Confirm the address is trusted HTTPS on the guest and that consent was accepted. Keep mobile worker tabs awake. Check the device status and event log. |
| Job says Waiting to resume | Reconnect a consenting worker to the same cluster. Use Activity to confirm reassignment and accepted results. |
| Install was interrupted during upstream checkout | Keep the failed checkout for diagnosis or move only the incomplete frontend/.live/wasimoff directory aside after stopping SwarmCloud. Rerun install. Leave clusters.sqlite and any backups alone. |
| Move or update | Back up SQLite first. Extract into a new folder, install, restore to a fresh data directory and validate a reference workload before switching over. |

## Future remote access

When a specific remote-access requirement arises, use a named HTTPS tunnel or a trusted reverse proxy that preserves host matching, WebSocket upgrades, and streaming events. Keep the operator listener private. An always-on deployment needs persistent storage and a managed process tree with documented recovery. Keep the private broker inaccessible directly. [Optional remote hosting design](README.md#invite-guests-over-trusted-https)

## Package contents and verification

The source-only release carries the lockfile, approved MIT license, upstream notices, runbooks, browser acceptance suites and sanitized benchmark evidence. It excludes dependencies, build output, private research, runtime databases, keys and raw local logs. See [third-party distribution obligations](THIRD-PARTY.md) before shipping prebuilt binaries. The task artifacts produced by the installer stay local. To reproduce the package, commit the source and run npm run release:pack. For automated checks see [REPRODUCE.md](REPRODUCE.md).
