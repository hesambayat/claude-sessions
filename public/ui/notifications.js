// Notifications: the page's own, and the NOTIFY ME button that turns them on.

import { createAnnouncer, notifyBody } from '../view/notify.js';
import { say } from './readout.js';
import { page, ui } from './state.js';

// The page's own notifications (view/notify.js says when). In the Mac app the app sends them
// itself; and none while this page is in front: you are looking at it.
export const announce = createAnnouncer((session, { title, waiting }) => {
  if (window.sessionsApp || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const body = notifyBody(session, { home: page.latest?.home || '', waiting });
  new Notification(title, { body, tag: session.sessionId, requireInteraction: true });
});

/** Shows NOTIFY ME while notifications are not on, and asks for them on a press. */
export function initNotifyButton() {
  if (window.sessionsApp) {
    // Inside the Mac app a page cannot keep notification permission: the app asks macOS once,
    // remembers the answer, and sends the notifications even with no window open.
    ui.notify.hidden = Boolean(window.sessionsApp.notifications);
    ui.notify.addEventListener('click', () => window.webkit.messageHandlers.sessionsApp.postMessage('notify'));
    window.sessionsAppNotified = (granted) => {
      ui.notify.hidden = granted;
      say(
        granted
          ? 'Notifications are on, even with this window closed.'
          : 'macOS blocked notifications for Sessions. Allow them in System Settings, Notifications.',
        { bad: !granted },
      );
    };
  } else if ('Notification' in window && Notification.permission === 'default') {
    ui.notify.hidden = false;
    ui.notify.addEventListener('click', async () => {
      const permission = await Notification.requestPermission();
      ui.notify.hidden = true;
      say(
        permission === 'granted'
          ? 'Notifications are on while this page stays open.'
          : 'Notifications are blocked. Change it in the browser settings for this page.',
        { bad: permission !== 'granted' },
      );
    });
  }
}
