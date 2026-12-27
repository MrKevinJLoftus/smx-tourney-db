module.exports = {
  FIND_USER_BY_EMAIL: `select * from user where username = ?`,
  CREATE_USER: `insert into
    user (username, hashed_pw, role)
    values (?, ?, ?)`,
  GET_ALL_USERS: `select id, username, role from user order by username`,
  UPDATE_ROLE: `update user set role = ? where id = ? and (role is null or role <> 'admin')`,
  GET_USER_BY_ID: `select * from user where id = ?`,
  UPDATE_PASSWORD: `update user set hashed_pw = ? where id = ?`
}