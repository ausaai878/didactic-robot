/**
 * Recorder Client - communicates with dedicated recorder service
 */

const http = require('http');
const pool = require('../config/database');
const jwt = require('jsonwebtoken');

const RECORDER_SERVICE_URL = process.env.RECORDER_SERVICE_URL || 'http://recorder:3100';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://web.queenaxe.com';
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-here';

// Parse URL
const recorderUrl = new URL(RECORDER_SERVICE_URL);

/**
 * Make HTTP request to recorder service
 */
function makeRequest(method, path, data = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: recorderUrl.hostname,
      port: recorderUrl.port || 3100,
      path: path,
      method: method,
      headers: {
        'Content-Type': 'application/json'
      }
    };

    const req = http.request(options, (res) => {
      let body = '';
      
      res.on('data', chunk => body += chunk);
      
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
          }
        } catch (err) {
          reject(new Error(`Parse error: ${err.message}`));
        }
      });
    });

    req.on('error', reject);

    if (data) {
      req.write(JSON.stringify(data));
    }

    req.end();
  });
}

/**
 * Generate auth token for recorder bot
 * Uses real user ID 5 (created via CREATE_RECORDER_USER.sql)
 */
function generateRecorderToken(classId) {
  const payload = {
    id: 5,  // Real recorder bot user ID from database
    role: 'student',
    name: 'Recording Bot',
    email: 'recorder@system.local',
    classId: classId
  };
  
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' });
}

/**
 * Start browser recording
 */
async function startBrowserRecording(classId) {
  console.log(`[RECORDER-CLIENT] Starting recording for class-${classId}`);

  try {
    // Generate auth token
    const authToken = generateRecorderToken(classId);

    // Call recorder service FIRST to get actual filename
    const meetingUrl = `${FRONTEND_URL}/meeting/${classId}?recorder=true`;
    
    const result = await makeRequest('POST', '/start', {
      classId,
      meetingUrl,
      authToken
    });

    console.log(`[RECORDER-CLIENT] Recorder started, got filename: ${result.fileName}`);

    // NOW create DB entry with the ACTUAL filename from recorder
    const RECORDINGS_DIR = process.env.RECORDING_OUTPUT_DIR || path.join(__dirname, '../../class-recordings');
    const filePath = path.join(RECORDINGS_DIR, result.fileName);
    
    const dbResult = await pool.query(
      `INSERT INTO class_recordings (class_id, file_name, file_path, status, recording_provider, started_at)
       VALUES ($1, $2, $3, 'recording', 'puppeteer', NOW())
       RETURNING id`,
      [classId, result.fileName, filePath]
    );

    const recordingId = dbResult.rows[0].id;

    console.log(`[RECORDER-CLIENT] DB entry created with ID: ${recordingId}`);

    return { ok: true, recordingId, fileName: result.fileName };

  } catch (error) {
    console.error(`[RECORDER-CLIENT] Start failed:`, error.message);
    
    // Update DB to failed if entry was created
    try {
      await pool.query(
        `UPDATE class_recordings SET status='failed', ended_at=NOW() 
         WHERE class_id=$1 AND status='recording'`,
        [classId]
      );
    } catch (dbErr) {
      console.error(`[RECORDER-CLIENT] DB update failed:`, dbErr.message);
    }

    throw error;
  }
}

/**
 * Stop browser recording
 */
async function stopBrowserRecording(classId) {
  console.log(`[RECORDER-CLIENT] Stopping recording for class-${classId}`);

  try {
    // Call recorder service
    const result = await makeRequest('POST', '/stop', { classId });

    if (!result.ok) {
      throw new Error('Recorder service returned not ok');
    }

    // Update DB
    if (result.fileSize && result.duration) {
      await pool.query(
        `UPDATE class_recordings 
         SET status='completed', file_size=$1, duration=$2, ended_at=NOW()
         WHERE class_id=$3 AND status='recording'`,
        [result.fileSize, result.duration, classId]
      );

      console.log(`[RECORDER-CLIENT] Recording completed: ${result.fileName}`);
      console.log(`[RECORDER-CLIENT] Size: ${(result.fileSize / 1024 / 1024).toFixed(2)} MB, Duration: ${result.duration}s`);
    } else {
      await pool.query(
        `UPDATE class_recordings SET status='completed', ended_at=NOW()
         WHERE class_id=$1 AND status='recording'`,
        [classId]
      );
    }

    return { ok: true };

  } catch (error) {
    console.error(`[RECORDER-CLIENT] Stop failed:`, error.message);

    // Mark as failed
    try {
      await pool.query(
        `UPDATE class_recordings SET status='failed', ended_at=NOW()
         WHERE class_id=$1 AND status='recording'`,
        [classId]
      );
    } catch (dbErr) {
      console.error(`[RECORDER-CLIENT] DB update failed:`, dbErr.message);
    }

    throw error;
  }
}

/**
 * Check if recording is active
 */
async function isRecording(classId) {
  try {
    const result = await makeRequest('GET', `/status/${classId}`);
    return result.recording === true;
  } catch (error) {
    console.error(`[RECORDER-CLIENT] Status check failed:`, error.message);
    return false;
  }
}

/**
 * Get recording status
 */
async function getRecordingStatus(classId) {
  try {
    const result = await makeRequest('GET', `/status/${classId}`);
    return result.recording ? result : null;
  } catch (error) {
    console.error(`[RECORDER-CLIENT] Status failed:`, error.message);
    return null;
  }
}

module.exports = {
  startBrowserRecording,
  stopBrowserRecording,
  isRecording,
  getRecordingStatus
};
