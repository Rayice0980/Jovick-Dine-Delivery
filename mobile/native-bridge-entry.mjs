import { Geolocation } from "@capacitor/geolocation";
import { LocalNotifications } from "@capacitor/local-notifications";
import { CapacitorHttp, registerPlugin } from "@capacitor/core";
import { FirebaseMessaging } from "@capacitor-firebase/messaging";
const BackgroundGeolocation = registerPlugin("BackgroundGeolocation");
let pushListeners = [], tokenHandler, openHandler;

export async function startLocation(onPosition, onError) {
  const permission = await Geolocation.requestPermissions();
  if (permission.location !== "granted" && permission.coarseLocation !== "granted")
    throw new Error("Location permission was not granted.");
  if ((await LocalNotifications.checkPermissions()).display !== "granted")
    await LocalNotifications.requestPermissions();
  return BackgroundGeolocation.addWatcher({
    backgroundTitle: "Jovick Rider shift",
    backgroundMessage: "Location is shared with Jovick while your shift is active.",
    requestPermissions: true, stale: false, distanceFilter: 25,
  }, (location, error) => error ? onError(error) : location && onPosition({
    coords: { latitude: location.latitude, longitude: location.longitude }, timestamp: location.time,
  }));
}
export const stopLocation = (id) => BackgroundGeolocation.removeWatcher({ id });
export async function postLocation(config, session, lat, lng) {
  return CapacitorHttp.post({
    url: config.url + "/functions/v1/rider-service",
    headers: { apikey: config.key, Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
    data: { operation: "rider_report_location", parameters: { p_lat: lat, p_lng: lng } },
  });
}
export async function registerPush(onToken, onOpen) {
  const permission = await FirebaseMessaging.requestPermissions();
  if (permission.receive !== "granted") throw new Error("Notification permission was not granted.");
  tokenHandler = onToken; openHandler = onOpen;
  if (!pushListeners.length) {
    pushListeners.push(await FirebaseMessaging.addListener("tokenReceived", (event) => tokenHandler?.(event.token)));
    pushListeners.push(await FirebaseMessaging.addListener("notificationActionPerformed", (event) => openHandler?.(event)));
  }
  return (await FirebaseMessaging.getToken()).token;
}
export async function unregisterPush() {
  for (const listener of pushListeners) await listener.remove();
  pushListeners = []; tokenHandler = null; openHandler = null;
  await FirebaseMessaging.deleteToken();
}
export async function enableAlerts() {
  const permission = await LocalNotifications.requestPermissions();
  return permission.display === "granted";
}
export async function alertDelivery() {
  const permission = await LocalNotifications.checkPermissions();
  if (permission.display !== "granted") return;
  await LocalNotifications.schedule({ notifications: [{
    id: Math.floor(Date.now() % 2147483647),
    title: "Jovick Rider", body: "A new delivery is waiting.",
  }] });
}
