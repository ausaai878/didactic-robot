const { Client } = require('pg');
const client = new Client({ user: 'postgres', password: 'postgres', database: 'language_lms' });
client.connect().then(() => {
  client.query("SELECT id, role FROM users WHERE role = 'Admin' OR role = 'admin'").then(res => {
    console.log(res.rows);
    client.end();
  });
});
