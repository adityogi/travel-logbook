// Read-only examples. They never enter IndexedDB or personal totals unless
// the user explicitly saves a copy.
const SAMPLES = [
  {
    id: 'japan', name: 'Japan in Bloom', destinations: ['Japan'], currency: 'JPY',
    startDate: '2026-04-04', endDate: '2026-04-10', budget: 125000,
    route: ['Tokyo', 'Kawaguchiko'], mode: 'train', fare: 4130, room: 'Lakeside ryokan', rate: 14000,
    notes: [
      ['food', 'Breakfast at Tsukiji. Still thinking about the warm tamagoyaki.', 1200],
      ['sightseeing', 'Climbed the steps to Chureito Pagoda just as the clouds cleared over Fuji.', 0],
      ['nature', 'Cherry blossoms along the north shore of the lake.', 0],
      ['culture', 'Learned to whisk matcha at a tiny tea house.', 2200]
    ]
  },
  {
    id: 'italy', name: 'Amalfi Coast', destinations: ['Italy'], currency: 'EUR',
    startDate: '2025-09-12', endDate: '2025-09-17', budget: 1050,
    route: ['Salerno', 'Positano'], mode: 'ferry', fare: 26, room: 'Casa Rosa', rate: 155,
    notes: [
      ['food', 'Espresso and a lemon pastry by the harbor.', 5.5],
      ['sightseeing', 'The whole town looked like a stack of postcards from the beach.', 0],
      ['adventure', 'Hiked the Path of the Gods with a picnic lunch.', 12],
      ['food', 'Fresh pasta on the terrace at sunset.', 34]
    ]
  },
  {
    id: 'iceland', name: 'Iceland Road Trip', destinations: ['Iceland'], currency: 'USD',
    startDate: '2025-06-02', endDate: '2025-06-09', budget: 1500,
    route: ['Reykjavík', 'Vík'], mode: 'car', fare: 310, room: 'South Coast Guesthouse', rate: 125,
    notes: [
      ['culture', 'Walked the old harbor before picking up the car.', 0],
      ['nature', 'Got completely soaked at Skógafoss. Worth every drop.', 7],
      ['adventure', 'Black sand, basalt columns and puffins on the cliffs.', 0],
      ['food', 'A bowl of soup and warm rye bread after a windy day.', 23]
    ]
  }
];

function sampleJournal(sample) {
  const { id, name, destinations, currency, startDate, endDate, budget, route, mode, fare, room, rate, notes } = sample;
  const when = (offset, hour) => {
    const date = calendarDate(startDate);
    date.setDate(date.getDate() + offset);
    date.setHours(hour);
    return date.toISOString();
  };
  const cover = `assets/${id}.webp`;
  const trip = { id, name, destinations, currency, startDate, endDate, cover, budget, sample: true };
  const bundle = {
    activities: notes.map(([category, text, cost], i) => ({
      category, text, cost, timestamp: when(i, i ? 15 : 8), photo: i === 1 ? cover : null, rating: i % 2 ? 5 : 4
    })),
    legs: [{ mode, cost: fare, from: route[0], to: route[1], departTime: when(0, 9), arriveTime: when(0, 12) }],
    rides: [{ mode: 'taxi', cost: currency === 'JPY' ? 1800 : 18, timestamp: when(0, 13) }],
    stays: [{ name: room, roomType: 'private', checkIn: startDate, checkOut: endDate, costMode: 'perNight', cost: rate }]
  };
  return { trip, bundle };
}
