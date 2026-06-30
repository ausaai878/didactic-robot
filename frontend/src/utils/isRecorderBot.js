/**
 * Detect if current session is a recorder bot
 * Recorder bots load meeting with ?recorder=true param
 */

export function isRecorderBot() {
  const params = new URLSearchParams(window.location.search);
  return params.get('recorder') === 'true';
}

export function hideRecorderBotUI() {
  // Add CSS class to hide UI elements for recorder
  if (isRecorderBot()) {
    document.body.classList.add('recorder-bot-session');
    
    // Import CSS dynamically
    import('./recorderBot.css');
  }
}
