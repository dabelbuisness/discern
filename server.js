{
  "name": "discern-backend",
  "version": "1.0.0",
  "description": "Backend Discern — commandes & admin",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "dev": "node --watch server.js"
  },
  "dependencies": {
    "express": "^4.19.2",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "nodemailer": "^6.9.13",
    "express-rate-limit": "^7.2.0",
    "cookie-parser": "^1.4.6",
    "jsonwebtoken": "^9.0.2"
  }
}
