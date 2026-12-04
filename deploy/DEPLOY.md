# Hosting on your own domain

The server delivers both parts from one address:

- the **web app** at `https://your-domain`, which works in any browser on a PC or phone
- the **API** at `https://your-domain/api`, which the Android and iPhone apps use

Caddy sits in front of the server and gets the HTTPS certificate automatically.
The examples use `counselling.example.edu`; replace it with your domain everywhere.

## 1. What you need

- **A domain or sub-domain**, for example `counselling.your-university.edu`.
- **A Linux server (VPS)** with Ubuntu 24.04, 2 GB RAM, 1-2 CPUs and 25 GB disk.
  That is enough for a few thousand students. Any provider works: a university server, AWS Lightsail, DigitalOcean, Hetzner, Azure or similar.
  Student records are personal data. Check with your university IT office which hosting provider and country are allowed.
- **A DNS record:** in your domain's DNS settings, add an **A record** that points the name to the server's public IP address.

## 2. Prepare the server (run once, as a user with sudo)

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install curl git ufw unattended-upgrades
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw --force enable
```

Install Node.js 24:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt -y install nodejs
```

Install Caddy by following the steps on caddyserver.com/docs/install (Debian/Ubuntu section).

Create an account for the app and its folders:

```bash
sudo useradd --system --home /var/lib/counselling --shell /usr/sbin/nologin counselling
sudo mkdir -p /opt/counselling /var/lib/counselling /etc/counselling
sudo chown counselling:counselling /var/lib/counselling && sudo chmod 700 /var/lib/counselling
```

## 3. Copy the app and build it

From your own computer, copy the project to the server. Do **not** copy `server/data`, which holds your local test data:

```bash
rsync -av --exclude node_modules --exclude server/data --exclude .git ~/academic-counselling-app/ user@SERVER_IP:/tmp/counselling/
```

Then on the server:

```bash
sudo rsync -a /tmp/counselling/ /opt/counselling/ && sudo chown -R root:root /opt/counselling
cd /opt/counselling/server && sudo npm ci --omit=dev
cd /opt/counselling/mobile && sudo npm ci && sudo npx expo export -p web
```

## 4. Settings

```bash
sudo cp /opt/counselling/deploy/counselling.env.example /etc/counselling/counselling.env
sudo chmod 600 /etc/counselling/counselling.env
openssl rand -hex 48        # paste the result as JWT_SECRET
sudo nano /etc/counselling/counselling.env
```

Fill in your domain in `CORS_ORIGINS`, and set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `JWT_SECRET` and `BACKUP_PASSPHRASE`.
Keep the backup passphrase in a safe place off the server.

Do **not** run `npm run seed` on the real server: it adds demo colleges, accounts and students.

## 5. Start the server and daily backups

```bash
sudo cp /opt/counselling/deploy/counselling*.service /opt/counselling/deploy/counselling-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now counselling counselling-backup.timer
sudo journalctl -u counselling -n 20      # should say "Web app served from ..."
```

## 6. HTTPS with Caddy

```bash
sudo cp /opt/counselling/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile            # put your domain on the first line
sudo systemctl reload caddy
```

Open `https://your-domain`. The sign-in page should load with a padlock in the address bar.

## 7. First sign-in and setting up people

1. The Chairman of the Academic Advising Unit signs in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
   The app asks you to choose a new password first.
   After that, delete `ADMIN_PASSWORD` from the settings file. It is only used on the very first start.
2. **Manage > Colleges and programs:** add each college and the programs under it.
3. **Manage > Assistant administrators > + Add assistant admin:** choose the college, then the program.
4. **Manage > Faculty > + Add faculty:** choose the college.
5. Give each person their email and temporary password privately.
   At their first sign-in they must choose their own password.
6. Faculty then upload their advisee list (Students tab) and add the courses they teach (My courses tab).

## 8. Phones

- **Straight away:** open `https://your-domain` in Safari or Chrome on the phone, then use Share > *Add to Home Screen*.
- **Android and iPhone apps:**
  1. In `mobile/eas.json`, change `https://counselling.example.edu` to your domain.
  2. On your own computer, in `mobile/`, run:

     ```bash
     npm i -g eas-cli && eas login
     eas build -p android --profile preview      # APK file you can share directly
     eas build -p android --profile production   # for Google Play
     eas build -p ios --profile production       # for the App Store / TestFlight (needs an Apple Developer account)
     ```

  3. Change `bundleIdentifier` and `package` in `mobile/app.json` to your university's reverse domain before the first store build.
     They cannot be changed after publishing.

## 9. Updating the app later

Copy the new version to `/tmp/counselling` as in step 3, then:

```bash
sudo rsync -a --exclude server/data /tmp/counselling/ /opt/counselling/
cd /opt/counselling/server && sudo npm ci --omit=dev
cd /opt/counselling/mobile && sudo npm ci && sudo npx expo export -p web
sudo systemctl restart counselling
```

The database in `/var/lib/counselling` is not touched by updates.

## 10. Backups

The backup timer writes an encrypted copy to `/var/lib/counselling/backups` at 02:30 every day and keeps 14 copies.
Copy them off the server regularly, for example with `rsync` from another machine, or with your provider's snapshot feature.

To restore a backup:

```bash
sudo systemctl stop counselling
cd /var/lib/counselling && sudo mkdir -p old && sudo mv counselling.db* old/
sudo bash -c 'set -a; . /etc/counselling/counselling.env; set +a; cd /opt/counselling/server && \
  node --no-warnings src/restore.js /var/lib/counselling/backups/<file>.db.enc /var/lib/counselling/counselling.db'
sudo chown counselling:counselling /var/lib/counselling/counselling.db
sudo systemctl start counselling
```

When the restored data looks right, delete `/var/lib/counselling/old`.
