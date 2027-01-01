// What kind of phone this is, for advice that differs between them.

/** iPhones and iPads, whichever browser: they all use Safari's engine. An iPad says it is a Mac. */
export const isApple = ({ userAgent, maxTouchPoints }) => /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/** A headset's microphone is far from the pipes, and Bluetooth ones cut off the high sound the chanter is found by. */
export const isHeadset = ({ label = '', sampleRate }) => /bluetooth|airpods|headset|hands-?free/i.test(label) || (sampleRate > 0 && sampleRate <= 16000);

export const blockedAdvice = ({ apple, installed }) => `Microphone access is blocked. ${
  apple && installed ? 'Close Strike In, open it again, press Start and choose Allow.'
  : apple ? 'Tap the button beside the web address, open the website settings, allow the microphone, then press Start again.'
  : installed ? 'Press and hold the Strike In icon on your home screen, open App info or Site settings, allow the microphone, then press Start again.'
  : 'Tap the icon beside the web address, allow the microphone, then press Start again.'}`;
