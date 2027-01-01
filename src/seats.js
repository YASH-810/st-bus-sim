// Places in the bus, [x, z, 1 = by the aisle]. 0 is the conductor's. Rows match SEATL and SEATR in tools/build-bus.py
export const SEATS = [...Array.from({ length: 8 }, (_, i) => [.74, -2.95 + i * .91]), ...Array.from({ length: 9 }, (_, i) => [-.74, -2.95 + i * .93])].flatMap(([x, z]) => [[x + Math.sign(x) * .222, z, 0], [x - Math.sign(x) * .222, z, 1]]).sort((a, b) => a[2] - b[2] || Math.sin(a[0] * 9 + a[1] * 77) - Math.sin(b[0] * 9 + b[1] * 77)); SEATS.unshift([.86, 6.1, 0]);
export const WHEEL = [-.74, 6.1]; // the driver's
