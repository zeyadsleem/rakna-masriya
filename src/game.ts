export interface Level {
  id: number;
  name: string;
  scene: string;
  traffic: number;
  cones: number;
  time: number;
  curve: number;
  bay: number;
  stops: string[];
  diversion?: boolean;
  night?: boolean;
}
export const LEVELS: Level[] = [
  {
    id: 1,
    name: "المنيب إلى كارفور",
    scene: "تعلّم النداء",
    traffic: 5,
    cones: 4,
    time: 110,
    curve: 70,
    bay: 118,
    stops: ["البحر الأعظم", "صقر قريش", "كارفور المعادي"],
  },
  {
    id: 2,
    name: "كارفور إلى أكاديمية الشرطة",
    scene: "مخارج متتالية",
    traffic: 7,
    cones: 6,
    time: 105,
    curve: 100,
    bay: 110,
    stops: ["المقطم", "التجمع الخامس", "طريق السويس"],
  },
  {
    id: 3,
    name: "السويس إلى السلام",
    scene: "نفق وموقف",
    traffic: 8,
    cones: 7,
    time: 100,
    curve: 90,
    bay: 104,
    stops: ["عدلي منصور", "نفق السلام", "موقف العاشر"],
  },
  {
    id: 4,
    name: "السلام إلى مسطرد",
    scene: "سلالم ومشاة",
    traffic: 10,
    cones: 8,
    time: 100,
    curve: 120,
    bay: 98,
    stops: ["مؤسسة الزكاة", "سلم المرج", "مسطرد"],
  },
  {
    id: 5,
    name: "مسطرد إلى الزراعي",
    scene: "نقل ثقيل يمين",
    traffic: 11,
    cones: 10,
    time: 95,
    curve: 110,
    bay: 94,
    stops: ["بهتيم", "شبرا بنها", "سلم قليوب"],
  },
  {
    id: 6,
    name: "الزراعي إلى 26 يوليو",
    scene: "تحويلة الوراق",
    traffic: 12,
    cones: 14,
    time: 95,
    curve: 140,
    bay: 90,
    diversion: true,
    stops: ["باسوس", "نزلة الوراق", "القومية"],
  },
  {
    id: 7,
    name: "26 يوليو إلى المريوطية",
    scene: "ذروة مسائية",
    traffic: 14,
    cones: 12,
    time: 90,
    curve: 155,
    bay: 86,
    diversion: true,
    stops: ["صفط اللبن", "كرداسة", "المريوطية"],
  },
  {
    id: 8,
    name: "المريوطية إلى المنيب ليلًا",
    scene: "إغلاق الحلقة",
    traffic: 15,
    cones: 15,
    time: 90,
    curve: 165,
    bay: 84,
    diversion: true,
    night: true,
    stops: ["الطالبية", "العمرانية", "المنيب"],
  },
];
export type VehicleType = "private" | "taxi" | "tuktuk" | "microbus" | "bus" | "truck";
export const VEHICLES: Record<
  VehicleType,
  { label: string; speed: number; radius: number; horn: number; hornDur: number }
> = {
  private: { label: "ملاكي / أوبر", speed: 105, radius: 32, horn: 392, hornDur: 0.32 },
  taxi: { label: "تاكسي", speed: 112, radius: 32, horn: 523, hornDur: 0.16 },
  tuktuk: { label: "توك توك", speed: 58, radius: 22, horn: 880, hornDur: 0.11 },
  microbus: { label: "ميكروباص", speed: 88, radius: 38, horn: 330, hornDur: 0.42 },
  bus: { label: "أتوبيس نقل عام", speed: 62, radius: 48, horn: 196, hornDur: 0.65 },
  truck: { label: "نقل", speed: 66, radius: 46, horn: 147, hornDur: 0.8 },
};
export const CARS = [
  {
    id: "white",
    name: "ملاكي بيضاء",
    color: "#f4f6f8",
    accent: "#2563eb",
    price: 0,
    type: "private" as VehicleType,
  },
  {
    id: "taxi",
    name: "تاكسي",
    color: "#facc15",
    accent: "#111827",
    price: 300,
    type: "taxi" as VehicleType,
  },
  {
    id: "microbus",
    name: "ميكروباص",
    color: "#f8fafc",
    accent: "#0ea5e9",
    price: 450,
    type: "microbus" as VehicleType,
  },
  {
    id: "red",
    name: "رياضية حمراء",
    color: "#dc2626",
    accent: "#7f1d1d",
    price: 650,
    type: "private" as VehicleType,
  },
];
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export function starsFor(timeLeft: number, damage: number) {
  return damage === 0 && timeLeft > 25 ? 3 : damage <= 2 ? 2 : 1;
}
export interface CarState {
  x: number;
  y: number;
  angle: number;
  speed: number;
  steer: number;
}
/** Easy arcade model: gentle throttle, strong grip, steering auto-centers. */
export function stepCar(
  c: CarState,
  input: { gas: boolean; brake: boolean; left: boolean; right: boolean },
  dt: number,
) {
  const steerTarget = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  const steerRate = steerTarget === 0 ? 7 : 4.5;
  c.steer += clamp(steerTarget - c.steer, -steerRate * dt, steerRate * dt);
  if (input.gas) c.speed += 118 * dt;
  else if (input.brake) c.speed -= (c.speed > 8 ? 260 : 110) * dt;
  else c.speed -= c.speed * 0.55 * dt;
  c.speed = clamp(c.speed, -80, 262);
  if (Math.abs(c.speed) < 2 && !input.gas && !input.brake) c.speed = 0;
  const grip = clamp(Math.abs(c.speed) / 150, 0, 1);
  c.angle += c.steer * 0.88 * grip * Math.sign(c.speed || 1) * dt;
  c.x += Math.cos(c.angle) * c.speed * dt;
  c.y += Math.sin(c.angle) * c.speed * dt;
  return c;
}
export const roadCenterY = (x: number, curve: number) =>
  520 + Math.sin(x / 760) * curve + Math.sin(x / 1730) * curve * 0.45;
