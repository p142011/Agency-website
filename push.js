'use strict';
/* Reusable Web Push. Yahan sirf PUBLIC VAPID key aati hai, private key KABHI nahi. */
window.CutlinePush = (() => {
  const VAPID_PUBLIC = 'BFalq6O08wd05c9M7mzz7Ljtbkkc5XIwS4Veysb4OXDjmQGnuCQOlha_W3A2xpYnVtdJ0w9Rkry5kpgCh91UIis';
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const bytes = s => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  async function save(db, sub){
    const { keys, endpoint } = sub.toJSON();
    const { error } = await db.rpc('save_push_subscription', { p_endpoint:endpoint, p_p256dh:keys.p256dh, p_auth:keys.auth });
    if (error) throw error;
  }
  return {
    supported,
    async isOn(db){
      if (!supported() || Notification.permission !== 'granted') return false;
      const sub = await current();
      if (sub) await save(db, sub);
      return !!sub;
    },
    async enable(db){
      if (!supported()) throw new Error('This browser does not support notifications. Use Chrome on Android.');
      if (VAPID_PUBLIC.startsWith('PASTE')) throw new Error('Notifications are not set up yet.');
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser site settings.');
      await navigator.serviceWorker.register('sw.js');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription()
        || await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:bytes(VAPID_PUBLIC) });
      await save(db, sub);
    },
    async disable(db){
      const sub = supported() && await current();
      if (!sub) return;
      await db.rpc('delete_push_subscription', { p_endpoint:sub.endpoint });
      await sub.unsubscribe();
    }
  };
})();
