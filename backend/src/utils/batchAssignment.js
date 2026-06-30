const pool = require('../config/database');

/**
 * Get IDs of batches assigned to a channel partner.
 * @param {number} partnerId 
 * @returns {Promise<number[]>}
 */
async function getAssignedBatchIds(partnerId) {
  const result = await pool.query(
    'SELECT batch_id FROM channel_partner_batches WHERE partner_id = $1',
    [partnerId]
  );
  return result.rows.map(r => r.batch_id);
}

module.exports = {
  getAssignedBatchIds
};
