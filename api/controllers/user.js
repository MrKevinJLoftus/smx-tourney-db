const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const dbconn = require('../database/connector');
const queries = require('../queries/user');
const authError = new Error('Your email or password is incorrect.');

const TOKEN_SECONDS = 8 * 24 * 60 * 60;

const rolesOf = (user) => ({ isAdmin: user.role === 'admin', isOrganizer: user.role === 'organizer' });

function loginResponse(user) {
  const { isAdmin, isOrganizer } = rolesOf(user);
  // The organizer role is left out of the token because it is always checked in the database.
  const token = jwt.sign(
    { email: user.username, userId: user.id, isAdmin },
    process.env.SMX_TDB_JWT_KEY,
    { expiresIn: TOKEN_SECONDS }
  );
  return { token, expiresIn: TOKEN_SECONDS, userId: user.id, isAdmin, isOrganizer };
}

exports.userLogin = async (req, res) => {
  if (!req.body.email || !req.body.password) {
    return res.status(400).json({message: 'Email and password are required.'});
  }
  console.log(`${req.body.email} logging in`);
  const fetchedUser = await dbconn.executeMysqlQuery(queries.FIND_USER_BY_EMAIL, [req.body.email]);
  if (!fetchedUser || fetchedUser.length < 1) {
    throw authError;
  }
  // found user
  const hashMatch = await bcrypt.compare(req.body.password, fetchedUser[0].hashed_pw);
  if (!hashMatch) {
    throw authError;
  }
  // hashes match, correct password entered
  console.log('login successful!');
  res.status(200).json(loginResponse(fetchedUser[0]));
}

exports.createUser = async (req, res) => {
  // create a new user and store it in the database
  if (!req.body.email || !req.body.password) {
    return res.status(400).json({message: 'Email and password are required.'});
  }
  const username = req.body.email;
  console.log(`creating new user ${username}`);
  
  // Check if user with this email already exists
  const existing = await dbconn.executeMysqlQuery(queries.FIND_USER_BY_EMAIL, [username]);
  if (existing && existing.length > 0) {
    return res.status(409).json({ message: 'User with this email already exists' });
  }
  
  const hash = await bcrypt.hash(req.body.password, 15)
  const createUserRes = await dbconn.executeMysqlQuery(queries.CREATE_USER, [username, hash, req.body.isOrganizer === true ? 'organizer' : null]);
  const newUserId = createUserRes.insertId;
  const newUser = await dbconn.executeMysqlQuery(queries.GET_USER_BY_ID, [newUserId]);
  console.log(`new user created: ${newUserId}`);
  res.status(200).json(loginResponse(newUser[0]));
};

exports.getUsers = async (req, res) => {
  const users = await dbconn.executeMysqlQuery(queries.GET_ALL_USERS);
  res.status(200).json(users.map((user) => ({ id: user.id, email: user.username, ...rolesOf(user) })));
};

/** The signed-in user's current roles, which may have changed since they logged in. */
exports.getMe = async (req, res) => {
  const [user] = await dbconn.executeMysqlQuery(queries.GET_USER_BY_ID, [req.userData.userId]);
  if (!user) return res.status(404).json({ message: 'User not found.' });
  res.status(200).json(rolesOf(user));
};

/** Grants or removes the organizer role. Admins already have everything it allows. */
exports.setOrganizer = async (req, res) => {
  const { isOrganizer } = req.body || {};
  if (typeof isOrganizer !== 'boolean') {
    return res.status(400).json({ message: 'isOrganizer must be true or false.' });
  }
  const [user] = await dbconn.executeMysqlQuery(queries.GET_USER_BY_ID, [req.params.id]);
  if (!user) return res.status(404).json({ message: 'User not found.' });
  if (user.role === 'admin') return res.status(409).json({ message: 'Admins can already run tournaments.' });
  await dbconn.executeMysqlQuery(queries.UPDATE_ROLE, [isOrganizer ? 'organizer' : null, user.id]);
  res.status(200).json({ id: user.id, email: user.username, isAdmin: false, isOrganizer });
};

exports.updatePassword = async (req, res) => {
  // Update user's password
  // req.userData is set by check-auth middleware
  const userId = req.userData.userId;
  const currentPassword = req.body.currentPassword;
  const newPassword = req.body.newPassword;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({message: 'Current password and new password are required.'});
  }

  // Fetch the user to verify current password
  const user = await dbconn.executeMysqlQuery(queries.GET_USER_BY_ID, [userId]);
  if (!user || user.length < 1) {
    return res.status(404).json({message: 'User not found.'});
  }

  // Verify current password
  const hashMatch = await bcrypt.compare(currentPassword, user[0].hashed_pw);
  if (!hashMatch) {
    return res.status(401).json({message: 'Current password is incorrect.'});
  }

  // Hash new password and update
  const newHash = await bcrypt.hash(newPassword, 15);
  await dbconn.executeMysqlQuery(queries.UPDATE_PASSWORD, [newHash, userId]);
  
  console.log(`Password updated for user ${userId}`);
  res.status(200).json({message: 'Password updated successfully.'});
};
