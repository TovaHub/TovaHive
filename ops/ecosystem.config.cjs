const path = require("node:path");

module.exports = {
  apps: [{
    name: "tovahive",
    cwd: path.resolve(__dirname, ".."),
    script: path.join(__dirname, "run-tovahive.py"),
    interpreter: "/usr/bin/python3",
    interpreter_args: "-I",
    instances: 1,
    exec_mode: "fork",
    autorestart: true,
    restart_delay: 2000,
    min_uptime: "10s",
    max_restarts: 5,
    kill_timeout: 10000,
  }],
};
