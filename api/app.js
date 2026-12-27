const path = require('path');
const express = require('express');
const bodyParser = require('body-parser');
const dotenv = require('dotenv');
dotenv.config({ override: true });

// external routing files
const userRoutes = require('./routes/user');
const eventRoutes = require('./routes/event');
const playerRoutes = require('./routes/player');
const eventPlayerRoutes = require('./routes/eventPlayer');
const matchRoutes = require('./routes/match');
const songRoutes = require('./routes/song');
const startGgImportRoutes = require('./routes/startGgImport');
const startGgPublicRoutes = require('./routes/startGgPublic');
const browseRoutes = require('./routes/browse');
const seedRoutes = require('./routes/seed');
const scoutRoutes = require('./routes/scout');
const tourneyImportRoutes = require('./routes/tourneyImport');
const weeklyChallengeRoutes = require('./routes/weeklyChallenge');
const tournamentRoutes = require('./routes/tournament');

// middleware
const requestLogger = require('./middleware/request-logger');

const app = express();

// A batch of tournament commands can hold several hundred entrants.
app.use('/api/tournament', bodyParser.json({ limit: '1mb' }));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({extended:false}));
app.use("/", express.static(path.join(__dirname, "ui")));
app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', "*");
    res.setHeader('Access-Control-Allow-Headers',
    'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    next();
});

// Request/Response logging middleware (should be after CORS but before routes)
app.use(requestLogger);

app.use("/api/user", userRoutes);
app.use("/api/event", eventRoutes);
app.use("/api/player", playerRoutes);
app.use("/api/eventPlayer", eventPlayerRoutes);
app.use("/api/match", matchRoutes);
app.use("/api/song", songRoutes);
app.use("/api/startgg-import", startGgImportRoutes);
app.use("/api/startgg", startGgPublicRoutes);
app.use("/api/browse", browseRoutes);
app.use("/api/seed", seedRoutes);
app.use("/api/scout", scoutRoutes);
app.use("/api/tourney-import", tourneyImportRoutes);
app.use("/api/weekly-challenge", weeklyChallengeRoutes);
app.use("/api/tournament", tournamentRoutes);


app.use((req, res, next) => {
    console.log('sending index.html');
    res.sendFile(path.join(__dirname, "ui", "index.html"));
});

// Custom error handler
app.use(function(err, req, res, next) {
    // Any request to this server will get here, and will send an HTTP
    // response with the error message provided
    console.log(err);
    res.status(500).json({ message: err.message });
});
  
module.exports = app;