module.exports = {
  apps: [
    {
      name: "financebro-backend",
      cwd: "./server",
      script: "src/server.js",
      exec_mode: "fork",
      instances: 1,
      watch: false,
      env: {
        NODE_ENV: "production",
        PORT: 5001,
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/financebro"
      }
    }
  ]
};
