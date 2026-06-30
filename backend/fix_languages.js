require('dotenv').config();
const pool = require('./src/config/database.js');

async function run() {
  // Capitalize first letter, lower rest for consistency
  try {
    await pool.query(`
      UPDATE courses 
      SET language = INITCAP(LOWER(TRIM(language)));
    `);
    
    await pool.query(`
      UPDATE batches 
      SET language = INITCAP(LOWER(TRIM(language)))
      WHERE language IS NOT NULL;
    `);

    await pool.query(`
      UPDATE demo_requests
      SET language = INITCAP(LOWER(TRIM(language)))
      WHERE language IS NOT NULL;
    `);
    
    console.log('Language normalization complete!');
  } catch (err) {
    console.error(err);
  }
  process.exit(0);
}
run();
