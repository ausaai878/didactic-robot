/**
 * Socket.IO singleton accessor.
 *
 * server.js calls setIo(io) once after creating the Socket.IO instance.
 * Any module that needs to emit events (e.g. liveClassController) calls getIo().
 *
 * This avoids circular require() chains between server.js and controllers.
 */

let _io = null;

function setIo(io) {
  _io = io;
}

function getIo() {
  return _io;
}

module.exports = { setIo, getIo };
