module.exports = {
  apps: [
    {
      name: "ga-timetracker",
      script: "server.js",
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      node_args: "--max-old-space-size=256",
      env_production: {
        NODE_ENV: "production",
        PORT: 5001,
      },
      // Log paths — create /var/log/ga-timesheet/ and chown to the app user first
      out_file: "/var/log/ga-timesheet/out.log",
      error_file: "/var/log/ga-timesheet/error.log",
      merge_logs: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      // Auto-restart on crash; cap at 10 restarts/hour
      autorestart: true,
      max_restarts: 10,
      min_uptime: "10s",
      restart_delay: 3000,
      // Watch is disabled — use pm2 reload for deploys
      watch: false,
    },
  ],
};
