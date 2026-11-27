// Plain words for the Wi-Fi and Bluetooth panel. English is the source; Arabic is everyday wording.
import type { WifiAuth, WifiConnState, PacketProto } from '../simulation/radio/types';
import { fillPlural } from './arPlural';
import { isAr } from './uiLang';

export const REN = {
  title: 'Wi-Fi and Bluetooth', close: 'Close', tabWifi: 'Wi-Fi', tabBle: 'Bluetooth LE',
  simBanner: 'Simulated', simNote: 'Simulated (generic-model), not a real-device measurement',
  scopeNote: 'Only the Wi-Fi link, DHCP, DNS, HTTP and NTP are simulated. MQTT, TLS and real internet traffic are not simulated, so no MQTT rows appear here.',
  bleNote: 'This is a simulated Bluetooth LE only. It does not use your computer\u2019s Bluetooth.',
  status: 'Status', network: 'Network', ip: 'IP address', gateway: 'Gateway', channel: 'Channel', signal: 'Signal', mode: 'Mode', lastError: 'Last problem', none: 'None',
  modeOff: 'Off', modeSta: 'Connects to a network', modeAp: 'Is a network (access point)', modeApsta: 'Both',
  networks: 'Networks found', noNetworks: 'No networks found yet. Press Run and let your code scan for Wi-Fi.', packets: 'Packets (simulated)', noPackets: 'No packets yet. They show up after your code connects to Wi-Fi.',
  time: 'Time', direction: 'Direction', kind: 'Type', what: 'What', sent: 'sent', received: 'received', showLast: 'Showing the last {0} packets.',
  sStrong: 'Strong', sGood: 'Good', sWeak: 'Weak', hidden: 'hidden network', scenario: 'scenario value',
  role: 'Role', roleOff: 'Off', roleCentral: 'Looks for and connects to devices', rolePeripheral: 'Is a device others can find',
  scanning: 'Looking for devices', advertising: 'Announcing itself', yes: 'Yes', no: 'No',
  devices: 'Devices found', noDevices: 'No devices found yet. Start a Bluetooth scan in your code.', connectedTo: 'Connected to', nobody: 'Nobody',
  canConnect: 'can connect', cannotConnect: 'cannot connect', services: 'Services',
  noBoard: 'Your circuit has no board yet. Add an ESP32 board to see Wi-Fi and Bluetooth here.',
  noBoardRadio: '{0} has no Wi-Fi or Bluetooth, so there is nothing to show. Use an ESP32 board, or another board with Wi-Fi, to try it.',
  cOff: 'Wi-Fi is off', cIdle: 'Wi-Fi is on, not connected', cScanning: 'Looking for networks…', cConnecting: 'Connecting…', cConnected: 'Connected', cFailed: 'Could not connect', cDisconnected: 'Disconnected',
  r1: 'Unknown reason', r2: 'Sign-in expired', r3: 'The network disconnected', r8: 'The network disconnected', r15: 'Password check timed out', r200: 'Lost the signal', r201: 'No network with that name was found', r202: 'Wrong password, or sign-in failed', r203: 'The network refused the connection', r204: 'Password check timed out', r205: 'Connection failed', rOther: 'Problem code {0}',
  aOpen: 'Open (no password)', aWep: 'WEP', aWpa: 'WPA', aWpa2: 'WPA2', aWpa3: 'WPA3', aWpa23: 'WPA2/WPA3',
  pWifi: 'Wi-Fi', pDhcp: 'DHCP', pDns: 'DNS', pHttp: 'HTTP', pNtp: 'Time (NTP)', pBleLl: 'BLE link', pBleAtt: 'BLE data',
} as const;
export type RKey = keyof typeof REN;

export const RAR: Record<RKey, string> = {
  title: 'الواي فاي والبلوتوث', close: 'إغلاق', tabWifi: 'واي فاي', tabBle: 'بلوتوث LE',
  simBanner: 'محاكاة', simNote: 'محاكاة (نموذج عام)، مش قياس من جهاز حقيقي',
  scopeNote: 'المحاكاة بتغطي اتصال الواي فاي وDHCP وDNS وHTTP وNTP بس. MQTT وTLS وأي اتصال إنترنت حقيقي مش متحاكيين، فمش هتلاقي صفوف MQTT هنا.',
  bleNote: 'ده بلوتوث LE محاكاة بس. مش بيستخدم البلوتوث بتاع جهازك.',
  status: 'الحالة', network: 'الشبكة', ip: 'عنوان IP', gateway: 'البوابة', channel: 'القناة', signal: 'الإشارة', mode: 'الوضع', lastError: 'آخر مشكلة', none: 'مفيش',
  modeOff: 'مقفول', modeSta: 'بيتصل بشبكة', modeAp: 'هو نفسه شبكة (نقطة وصول)', modeApsta: 'الاتنين',
  networks: 'الشبكات اللي اتلقت', noNetworks: 'لسه ما اتلقتش شبكات. اضغط شغّل وخلي الكود بتاعك يدوّر على واي فاي.', packets: 'الحزم (محاكاة)', noPackets: 'لسه مفيش حزم. هتظهر بعد ما الكود بتاعك يتصل بالواي فاي.',
  time: 'الوقت', direction: 'الاتجاه', kind: 'النوع', what: 'إيه ده', sent: 'اتبعتت', received: 'اتستلمت', showLast: 'بيظهر آخر {0} حزمة.',
  sStrong: 'قوية', sGood: 'كويسة', sWeak: 'ضعيفة', hidden: 'شبكة مخفية', scenario: 'قيمة من السيناريو',
  role: 'الدور', roleOff: 'مقفول', roleCentral: 'بيدوّر على أجهزة ويتصل بيها', rolePeripheral: 'جهاز غيره يقدر يلاقيه',
  scanning: 'بيدوّر على أجهزة', advertising: 'بيعلن عن نفسه', yes: 'أيوه', no: 'لأ',
  devices: 'الأجهزة اللي اتلقت', noDevices: 'لسه ما اتلقتش أجهزة. ابدأ بحث بلوتوث (Bluetooth scan) في الكود بتاعك.', connectedTo: 'متصل بـ', nobody: 'حد',
  canConnect: 'ينفع يتصل بيه', cannotConnect: 'مينفعش يتصل بيه', services: 'الخدمات',
  noBoard: 'الدائرة لسه مفيهاش بورد. ضيف بورد ESP32 عشان تشوف الواي فاي والبلوتوث هنا.',
  noBoardRadio: 'البورد {0} مفيهوش واي فاي ولا بلوتوث، فمفيش حاجة تتعرض. استخدم بورد ESP32، أو أي بورد فيه واي فاي، عشان تجرّب.',
  cOff: 'الواي فاي مقفول', cIdle: 'الواي فاي شغال ومش متصل', cScanning: 'بيدوّر على شبكات…', cConnecting: 'بيتصل…', cConnected: 'متصل', cFailed: 'معرفش يتصل', cDisconnected: 'اتفصل',
  r1: 'سبب مجهول', r2: 'تسجيل الدخول انتهى', r3: 'الشبكة فصلت', r8: 'الشبكة فصلت', r15: 'فحص كلمة السر خد وقت طويل', r200: 'الإشارة اتقطعت', r201: 'مفيش شبكة بالاسم ده', r202: 'كلمة السر غلط، أو تسجيل الدخول فشل', r203: 'الشبكة رفضت الاتصال', r204: 'فحص كلمة السر خد وقت طويل', r205: 'الاتصال فشل', rOther: 'كود المشكلة {0}',
  aOpen: 'مفتوحة (من غير كلمة سر)', aWep: 'WEP', aWpa: 'WPA', aWpa2: 'WPA2', aWpa3: 'WPA3', aWpa23: 'WPA2/WPA3',
  pWifi: 'واي فاي', pDhcp: 'DHCP', pDns: 'DNS', pHttp: 'HTTP', pNtp: 'الوقت (NTP)', pBleLl: 'رابط BLE', pBleAtt: 'بيانات BLE',
};

// Modern Standard Arabic. All of this table is NEW for native review.
export const RMSA: Record<RKey, string> = {
  title: 'الواي فاي والبلوتوث', close: 'إغلاق', tabWifi: 'واي فاي', tabBle: 'بلوتوث LE',
  simBanner: 'محاكاة', simNote: 'محاكاة (نموذج عام)، وليست قياسًا من جهاز حقيقي',
  scopeNote: 'تغطي المحاكاة اتصال الواي فاي وDHCP وDNS وHTTP وNTP فقط. أما MQTT وTLS وأي اتصال إنترنت حقيقي فلا تتم محاكاتها، لذلك لن تجد صفوف MQTT هنا.',
  bleNote: 'هذا بلوتوث LE محاكى فقط. ولا يستخدم بلوتوث جهازك.',
  status: 'الحالة', network: 'الشبكة', ip: 'عنوان IP', gateway: 'البوابة', channel: 'القناة', signal: 'الإشارة', mode: 'الوضع', lastError: 'آخر مشكلة', none: 'لا يوجد',
  modeOff: 'متوقف', modeSta: 'يتصل بشبكة', modeAp: 'هو نفسه شبكة (نقطة وصول)', modeApsta: 'الاثنان',
  networks: 'الشبكات التي تم العثور عليها', noNetworks: 'لم يتم العثور على شبكات بعد. اضغط تشغيل ودع الكود يبحث عن واي فاي.', packets: 'الحزم (محاكاة)', noPackets: 'لا توجد حزم بعد. ستظهر بعد أن يتصل الكود بالواي فاي.',
  time: 'الوقت', direction: 'الاتجاه', kind: 'النوع', what: 'التفاصيل', sent: 'مُرسلة', received: 'مُستلمة', showLast: 'تُعرض آخر {0|حزمة|حزمتين|حزم|حزمة}.',
  sStrong: 'قوية', sGood: 'جيدة', sWeak: 'ضعيفة', hidden: 'شبكة مخفية', scenario: 'قيمة من السيناريو',
  role: 'الدور', roleOff: 'متوقف', roleCentral: 'يبحث عن الأجهزة ويتصل بها', rolePeripheral: 'جهاز يمكن لغيره العثور عليه',
  scanning: 'يبحث عن أجهزة', advertising: 'يعلن عن نفسه', yes: 'نعم', no: 'لا',
  devices: 'الأجهزة التي تم العثور عليها', noDevices: 'لم يتم العثور على أجهزة بعد. ابدأ بحث بلوتوث (Bluetooth scan) في الكود.', connectedTo: 'متصل بـ', nobody: 'لا أحد',
  canConnect: 'يمكن الاتصال به', cannotConnect: 'لا يمكن الاتصال به', services: 'الخدمات',
  noBoard: 'لا توجد لوحة في الدائرة بعد. أضف لوحة ESP32 لترى الواي فاي والبلوتوث هنا.',
  noBoardRadio: 'اللوحة {0} لا تحتوي على واي فاي ولا بلوتوث، لذلك لا يوجد شيء لعرضه. استخدم لوحة ESP32، أو أي لوحة فيها واي فاي، للتجربة.',
  cOff: 'الواي فاي متوقف', cIdle: 'الواي فاي يعمل وغير متصل', cScanning: 'يبحث عن شبكات…', cConnecting: 'جارٍ الاتصال…', cConnected: 'متصل', cFailed: 'تعذّر الاتصال', cDisconnected: 'انقطع الاتصال',
  r1: 'سبب غير معروف', r2: 'انتهت صلاحية تسجيل الدخول', r3: 'انقطعت الشبكة', r8: 'انقطعت الشبكة', r15: 'استغرق فحص كلمة المرور وقتًا طويلًا', r200: 'انقطعت الإشارة', r201: 'لا توجد شبكة بهذا الاسم', r202: 'كلمة المرور خاطئة، أو فشل تسجيل الدخول', r203: 'رفضت الشبكة الاتصال', r204: 'استغرق فحص كلمة المرور وقتًا طويلًا', r205: 'فشل الاتصال', rOther: 'رمز المشكلة {0}',
  aOpen: 'مفتوحة (بدون كلمة مرور)', aWep: 'WEP', aWpa: 'WPA', aWpa2: 'WPA2', aWpa3: 'WPA3', aWpa23: 'WPA2/WPA3',
  pWifi: 'واي فاي', pDhcp: 'DHCP', pDns: 'DNS', pHttp: 'HTTP', pNtp: 'الوقت (NTP)', pBleLl: 'رابط BLE', pBleAtt: 'بيانات BLE',
};

export function makeRT(lang: string | undefined) {
  const table: Record<RKey, string> = lang === 'MSA' ? RMSA : isAr(lang) ? RAR : (REN as Record<RKey, string>);
  return (k: RKey, ...v: string[]) => fillPlural(table[k], v).replace(/\{(\d)\}/g, (_m, i) => v[Number(i)] ?? '');
}
export type RT = ReturnType<typeof makeRT>;

const CONN: Record<WifiConnState, RKey> = { off: 'cOff', idle: 'cIdle', scanning: 'cScanning', connecting: 'cConnecting', connected: 'cConnected', failed: 'cFailed', disconnected: 'cDisconnected' };
export const connLabel = (t: RT, c: WifiConnState) => t(CONN[c]);
export const reasonLabel = (t: RT, code: number | null) => (code === null ? t('none') : ((`r${code}` in REN) ? t(`r${code}` as RKey) : t('rOther', String(code))));
const AUTH: Record<WifiAuth, RKey> = { open: 'aOpen', wep: 'aWep', 'wpa-psk': 'aWpa', 'wpa2-psk': 'aWpa2', 'wpa3-psk': 'aWpa3', 'wpa2-wpa3-psk': 'aWpa23' };
export const authLabel = (t: RT, a: WifiAuth) => t(AUTH[a]);
const PROTO: Record<PacketProto, RKey> = { 'wifi-mgmt': 'pWifi', dhcp: 'pDhcp', dns: 'pDns', http: 'pHttp', ntp: 'pNtp', 'ble-ll': 'pBleLl', 'ble-att': 'pBleAtt' };
export const protoLabel = (t: RT, p: PacketProto) => t(PROTO[p]);
export const signalLabel = (t: RT, rssi: number | null) => (rssi === null ? t('none') : `${rssi >= -60 ? t('sStrong') : rssi >= -75 ? t('sGood') : t('sWeak')} \u2066(${rssi} dBm)\u2069`);
