# Academic Counselling on a campus Windows PC

The PC runs one program, the server. It serves:

- the **web app**, which staff open in any browser on campus (PC or phone);
- the **API** used by the Android and iPhone apps.

The server starts by itself whenever Windows starts. If it stops, it starts again within a minute.
Every night at 02:00 it makes an encrypted backup.

Everything lives in one folder, `C:\Counselling`:

| Folder or file | What it holds |
|---|---|
| `app\` | the program. It is replaced when you update. |
| `data\` | the database with the student records. Only administrators can open it. |
| `data\backups\` | the nightly encrypted backups |
| `logs\` | `server.log` and `backup.log` |
| `certs\` | the HTTPS certificate, if you use one |
| `counselling.env` | the settings, including secrets. Only administrators can open it. |

## 1. Before you start: ask the IT office for

1. **A fixed address for the PC:** a static IP or a DHCP reservation. Ideally also a name, for example `counselling.your-university.edu`.
2. **An HTTPS certificate for that name**, as a `.pfx` file with its password. Without HTTPS, passwords and student records cross the network unencrypted.
3. **Approval to keep student records on this PC.** Also ask them to allow port 443 (or 4000) to reach it from the staff networks and Wi-Fi.

**The PC:**

- Windows 10 or 11 (Pro is best), or Windows Server 2019 or later.
- 16 GB RAM is far more than enough. The server uses about 150 MB.
- A wired network connection.
- If possible, a UPS so a power cut does not corrupt anything.
- Check that the time zone and clock are right (Settings > Time & language). Reports use the PC's clock.

## 2. Install Node.js

1. On nodejs.org, download **Node.js 24 LTS**, *Windows Installer (.msi)*, *64-bit*.
2. Install it with the default options. The "tools for native modules" step is not needed.

## 3. Copy the app onto the PC

1. Copy `counselling-windows-YYYYMMDD.zip` to the PC (for example on a USB stick).
2. Right-click the zip and choose **Properties**. Tick **Unblock** if you see it, then click **OK**.
3. Right-click the zip, choose **Extract All...**, and extract to `C:\`. You should now have `C:\Counselling\app\server`.

## 4. Install

1. Click Start and type `powershell`.
2. Right-click **Windows PowerShell** and choose **Run as administrator**.
3. Run:

```
powershell -ExecutionPolicy Bypass -File C:\Counselling\app\windows\install.ps1
```

It does the following:

- checks Node.js;
- locks the data folder;
- creates `C:\Counselling\counselling.env` with new secrets;
- opens the port in Windows Firewall, on campus (Domain and Private) networks only;
- stops the PC from sleeping;
- adds the two scheduled tasks;
- starts the server;
- shows the addresses it can be reached at.

At the end it shows a **backup passphrase** in yellow. **Write it down and keep it somewhere other than this PC.** Without it, the backups cannot be opened.

You can run `install.ps1` again at any time. It keeps the settings and the data.

## 5. Move the data from the Mac

On a brand-new install, the database is empty except for the Advising Unit account, `admin@university.edu`.
Its first password is `ChangeMe123!`, and that person must choose a new one at first sign-in.
To bring over the existing colleges, accounts and students instead, follow these steps.

**On the Mac**, in Terminal:

```
cd ~/academic-counselling-app/server
BACKUP_PASSPHRASE='choose-a-transfer-passphrase' BACKUP_DIR=~/Desktop npm run backup
```

1. This writes an encrypted file `counselling-YYYYMMDD-HHMMSS.db.enc` to the Desktop. It is safe to carry on a USB stick, because it is encrypted.
2. Stop the Mac server afterwards, so nobody keeps working on the old copy.

**On the Windows PC**, in PowerShell as administrator:

```
powershell -ExecutionPolicy Bypass -File C:\Counselling\app\windows\import-data.ps1 -BackupFile E:\counselling-YYYYMMDD-HHMMSS.db.enc -Replace
```

1. Type the transfer passphrase when it asks.
2. It loads the data and restarts the server. The empty database it replaces is kept beside it, renamed.
3. Everybody signs in again with their usual password.
4. Delete the `.db.enc` file from the USB stick and from the Mac Desktop.

## 6. HTTPS (recommended)

1. Put the certificate in `C:\Counselling\certs\`, for example as `counselling.pfx`.
2. Open the settings as administrator:

```
notepad C:\Counselling\counselling.env
```

3. Change these lines (remove the `#` in front of the HTTPS lines):

```
PORT=443
HTTPS_PFX=C:\Counselling\certs\counselling.pfx
HTTPS_PFX_PASSPHRASE=the certificate password
HTTP_REDIRECT_PORT=80
```

4. Run `install.ps1` again, so the firewall opens ports 443 and 80. It also restarts the server.

People can then open `https://counselling.your-university.edu` with no port number.
If IIS or another web server already uses port 80 or 443 on this PC, keep `PORT=4000` and leave out `HTTP_REDIRECT_PORT`.

## 7. Using it

- **On a PC:** open the address `install.ps1` showed in a browser. It looks like `https://counselling.your-university.edu` or `http://10.x.x.x:4000`.
- **On a phone:** open the same address in Safari or Chrome. Then choose Share > **Add to Home Screen** (iPhone) or the menu > **Add to Home screen** (Android).
- **Off campus:** it does not work unless IT gives you VPN access or publishes the server. That is their decision.

## 8. Day to day

Run all of these in PowerShell as administrator.

| To... | Run |
|---|---|
| See whether it is running, its addresses and the last log lines | `powershell -ExecutionPolicy Bypass -File C:\Counselling\app\windows\server.ps1 status` |
| Restart it (after changing `counselling.env`) | `... server.ps1 restart` |
| Stop it | `... server.ps1 stop` |
| Give someone a temporary password when nobody in the app can | `C:\Counselling\app\windows\reset-password.cmd name@university.edu` |
| Make a backup now | `C:\Counselling\app\windows\backup.cmd` |

**Backups:**

- `C:\Counselling\data\backups` keeps the last 14 nights. Each backup is encrypted with the backup passphrase.
- Once a week, copy the newest one to another place, such as a network share or an encrypted USB stick, so a dead disk does not take everything.
- You can also set `BACKUP_DIR` in `counselling.env` to a second disk or a share.
- To load a backup, use `import-data.ps1` (section 5), with the backup passphrase.

**Updating to a new version:**

1. Run `server.ps1 stop`.
2. Delete `C:\Counselling\app`, then extract the new zip to `C:\` again. The `data` folder and `counselling.env` are not in the zip, so they stay.
3. Run `install.ps1`.

**Removing it:**

- `uninstall.ps1` removes the scheduled tasks and the firewall rule.
- The `C:\Counselling` folder, with the data, stays until you delete it yourself.

## 9. If something is wrong

- **Not reachable from other computers.**
  - Run `server.ps1 status` on the PC.
  - If it says "running", the network is blocking it. Check whether Windows calls the network *Public*: `install.ps1` warns about that. Then ask IT to allow the port.
- **It says "NOT answering".** Read `C:\Counselling\logs\server.log`. The last lines say why. Common reasons:
  - a wrong certificate path or password;
  - another program already using the port.
- **Browser warning about the certificate.** The certificate's name must match the address people type. Use the name IT issued it for, not the IP address.
- **The PC was off.** Nothing is lost. The server starts again with Windows. Phones and browsers show an error until it is back.
