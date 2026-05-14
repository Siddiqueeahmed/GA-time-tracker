# GA Time Tracker — Deployment Guide

Target: Ubuntu 22.04 LTS, single VPS, nginx reverse proxy, pm2 process manager.

---

## 1. Prerequisites

```bash
# Node.js 20+ (via nvm)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
nvm install 20 && nvm use 20 && nvm alias default 20

# pm2
npm install -g pm2

# nginx + certbot
sudo apt install -y nginx certbot python3-certbot-nginx
```

---

## 2. App user + directories

```bash
sudo useradd -r -s /sbin/nologin ga-timetracker
sudo mkdir -p /opt/ga-timetracker /var/log/ga-timesheet
sudo chown ga-timetracker:ga-timetracker /opt/ga-timetracker /var/log/ga-timesheet
```

---

## 3. Deploy the backend

```bash
# Clone / copy files to server
rsync -avz --exclude node_modules --exclude data --exclude backups \
  ./backend/ user@server:/opt/ga-timetracker/

# On the server
cd /opt/ga-timetracker
npm install --omit=dev

# Create .env from template
cp .env.example .env
nano .env          # fill in JWT_SECRET, EMAIL_USER, EMAIL_PASS, CORS_ORIGINS, SENTRY_DSN
```

Required `.env` keys:

| Key | Description |
|-----|-------------|
| `JWT_SECRET` | Random 64-char hex. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `NODE_ENV` | `production` |
| `PORT` | `5001` (nginx proxies to this) |
| `CORS_ORIGINS` | `https://yourdomain.com` |
| `EMAIL_USER` | Office 365 SMTP username |
| `EMAIL_PASS` | Office 365 app password |
| `SENTRY_DSN` | From sentry.io project settings (leave blank to disable) |
| `DB_FILE` | Optional override; defaults to `data/app.db` |

### First-time seed

```bash
SEED_ADMIN_USERNAME=admin SEED_ADMIN_PASSWORD=<strong> \
SEED_GA_USERNAME=siddique.ahmed SEED_GA_PASSWORD=<strong> \
node scripts/seed-admin.js
```

### Start with pm2

```bash
sudo -u ga-timetracker pm2 start ecosystem.config.js --env production
sudo -u ga-timetracker pm2 save
sudo pm2 startup systemd -u ga-timetracker --hp /home/ga-timetracker
```

---

## 4. Build and deploy the frontend

```bash
# On your dev machine
cd my-app
echo "VITE_API_URL=" > .env.production   # leave blank — nginx serves /api from same origin
echo "VITE_SENTRY_DSN=<dsn>" >> .env.production
npm run build

# Copy dist/ to server
rsync -avz dist/ user@server:/var/www/ga-timetracker/
```

---

## 5. nginx config

Create `/etc/nginx/sites-available/ga-timetracker`:

```nginx
server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;

    root /var/www/ga-timetracker;
    index index.html;

    # API proxy
    location /api/ {
        proxy_pass         http://127.0.0.1:5001;
        proxy_http_version 1.1;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }

    location /healthz {
        proxy_pass http://127.0.0.1:5001;
    }

    # SPA fallback
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/ga-timetracker /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# TLS cert
sudo certbot --nginx -d yourdomain.com
```

---

## 6. Cron jobs

Add to the `ga-timetracker` user's crontab (`sudo crontab -u ga-timetracker -e`):

```cron
# Rolling backup every 15 minutes
*/15 * * * *  cd /opt/ga-timetracker && node scripts/backup.js >> /var/log/ga-timesheet/backup.log 2>&1

# Daily session cleanup at 03:00
0 3 * * *     cd /opt/ga-timetracker && node scripts/cleanup-sessions.js >> /var/log/ga-timesheet/cleanup.log 2>&1

# Verify most-recent backup is fresh (exit 1 = backup missed)
5 * * * *     cd /opt/ga-timetracker && node scripts/verify-backup.js >> /var/log/ga-timesheet/verify.log 2>&1

# SMTP smoke-test once a day at 06:00
0 6 * * *     cd /opt/ga-timetracker && node scripts/smtp-smoke-test.js >> /var/log/ga-timesheet/smtp.log 2>&1
```

---

## 7. Log rotation

Create `/etc/logrotate.d/ga-timesheet`:

```
/var/log/ga-timesheet/*.log {
    daily
    missingok
    rotate 30
    compress
    delaycompress
    notifempty
    sharedscripts
    postrotate
        pm2 reloadLogs
    endscript
}
```

---

## 8. Deploy update procedure

```bash
# 1. Copy new files
rsync -avz --exclude node_modules --exclude data --exclude backups \
  ./backend/ user@server:/opt/ga-timetracker/

# 2. Install any new deps
cd /opt/ga-timetracker && npm install --omit=dev

# 3. Zero-downtime reload (pm2 fork mode)
sudo -u ga-timetracker pm2 reload ga-timetracker

# 4. Rebuild and copy frontend
cd my-app && npm run build
rsync -avz dist/ user@server:/var/www/ga-timetracker/
```

---

## 9. Cookie notes

When the frontend and API are on the **same origin** (nginx proxies `/api/` to port 5001),
the `rt` and `ga_csrf` cookies work with no extra config — `SameSite=Strict` and no
`Domain` attribute required.

If you ever split the frontend to a different subdomain (e.g. `app.yourdomain.com` with
API at `api.yourdomain.com`), add `Domain=yourdomain.com` to both cookies in `auth.js`
and set `sameSite: "Lax"` instead of `"Strict"`.
