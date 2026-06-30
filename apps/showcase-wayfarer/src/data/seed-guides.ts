export type LanguagePhrase = {
  en: string;
  local: string;
  pronunciation?: string;
};

export type CityGuide = {
  tagline: string;
  vibe: string;
  essentials: {
    currency: string;
    best_rate: string;
    temp_range: string;
    best_months: string;
    language: string;
    water: string;
    water_note?: string;
    power: string;
    tipping: string;
  };
  visa: {
    requirement: string;
    duration: string;
    notes: string;
  };
  transport: Array<{ mode: string; desc: string }>;
  safety: {
    overall: string;
    score: number; // 1-5
    tips: string[];
  };
  hidden_gems: Array<{ name: string; type: string; why: string }>;
  food: {
    must_try: Array<{ name: string; note: string }>;
    budget: string;
    note: string;
  };
  local_tips: string[];
  /** Basic phrases in the city's primary language. Empty array on old/cached guides. */
  language_basics: LanguagePhrase[];
};

export const SEED_GUIDES: Record<string, CityGuide> = {
  tokyo: {
    tagline: "Order inside the chaos.",
    vibe: "urban",
    essentials: {
      currency: "Japanese Yen (¥)",
      best_rate: "7-Eleven ATMs beat the airport counters",
      temp_range: "9–26°C",
      best_months: "Late Mar–May, Oct–Nov",
      language: "Japanese",
      water: "Tap is fine",
      power: "Type A/B · 100V",
      tipping: "Never. It can offend."
    },
    visa: { requirement: "Visa-free", duration: "90 days", notes: "Just a landing card on arrival. No fee, no fuss." },
    transport: [
      { mode: "Trains", desc: "The Yamanote loop gets you 80% of the way. Get a Suica card, tap in, forget about it." },
      { mode: "Taxis", desc: "Spotless and pricey. Doors open themselves — don't touch them." },
      { mode: "On foot", desc: "Neighbourhoods are dense. Half the good stuff is down an alley with no sign." }
    ],
    safety: {
      overall: "Extremely safe",
      score: 5,
      tips: [
        "Lost wallets get handed in. Genuinely.",
        "The only real risk is missing the last train — it stops near midnight.",
        "Bicycle theft is the one petty crime. Lock it."
      ]
    },
    hidden_gems: [
      { name: "Golden Gai", type: "Nightlife", why: "Six alleys of bars the size of a closet. Find one with a lit lantern and no cover charge." },
      { name: "Yanaka Ginza", type: "Neighbourhood", why: "Old Tokyo that survived the war. Sunset over the stairs, cats everywhere, zero chains." },
      { name: "Shimokitazawa", type: "District", why: "Vintage shops and tiny live houses. Where Tokyo goes when it wants to be uncool on purpose." }
    ],
    food: {
      must_try: [
        { name: "Standing sushi", note: "Eat at the counter, no reservation, pay half. Uogashi Nihon-ichi." },
        { name: "Tonkatsu", note: "Find a place with a queue of salarymen. That's the signal." },
        { name: "Konbini egg sandwich", note: "Sounds mad. It isn't. Lawson's is the one." }
      ],
      budget: "¥1,000 lunch / ¥4,000 dinner",
      note: "Tipping is not a thing here. Don't."
    },
    local_tips: [
      "Stand on the left of the escalator. Tokyo only — Osaka flips it.",
      "Carry cash. A lot of the best places still don't take cards.",
      "Bins barely exist. Carry a small bag for your rubbish.",
      "One IC card covers trains, vending machines and most konbini. One tap life.",
      "Convenience store fried chicken (Lawson's karaage-kun) beats most restaurant options at 3am.",
      "Shimokitazawa Sunday morning: record shops open at noon, flea market in the park, every coffee shop is independent.",
      "The Yanaka Ginza shotengai (shopping street) has a calligrapher who'll write your name in Japanese for ¥500.",
      "Tokyo has over 200 Michelin-starred restaurants — Sukiyabashi Jiro aside, the starred ramen shops (like Fuunji in Shinjuku) have no reservation, no attitude, same quality.",
      "Last train is around midnight. After that: night buses, taxis, or find a 24-hour manga café (they rent booths with reclining chairs — ¥1,500 for a few hours).",
      "Harajuku Takeshita Street is for teenagers. Omotesando, two minutes away, is for adults who like architecture — the Ando, SANAA, and Herzog & de Meuron buildings are free to walk through."
    ],
    language_basics: [
      { en: "hello", local: "こんにちは", pronunciation: "kohn-nee-chee-wah" },
      { en: "thank you", local: "ありがとう", pronunciation: "ah-ree-gah-toh" },
      { en: "yes", local: "はい", pronunciation: "hai" },
      { en: "no", local: "いいえ", pronunciation: "ee-eh" },
      { en: "please", local: "お願いします", pronunciation: "oh-neh-gai-shi-mass" },
      { en: "how much?", local: "いくらですか?", pronunciation: "ee-koo-rah des-kah" },
      { en: "excuse me", local: "すみません", pronunciation: "soo-mee-mah-sen" },
      { en: "goodbye", local: "さようなら", pronunciation: "sah-yoh-nah-rah" }
    ]
  },
  bangkok: {
    tagline: "Heat, noise, and the best food going.",
    vibe: "urban",
    essentials: {
      currency: "Thai Baht (฿)",
      best_rate: "SuperRich orange branches, not the airport",
      temp_range: "26–35°C",
      best_months: "Nov–Feb (dry, cooler)",
      language: "Thai",
      water: "Bottled only — never the tap",
      power: "Type A/B/C · 220V",
      tipping: "Round up. Not expected, always nice."
    },
    visa: { requirement: "Visa-free", duration: "60 days", notes: "Extendable once at immigration for 30 more days." },
    transport: [
      { mode: "BTS Skytrain", desc: "Air-conditioned salvation above the traffic. Get a Rabbit card." },
      { mode: "Tuk-tuk", desc: "Agree the price before you sit down, or don't sit down. A taxi is usually cheaper." },
      { mode: "River boats", desc: "The Chao Phraya express beats any road. Orange flag is the local line." }
    ],
    safety: {
      overall: "Safe, stay sharp",
      score: 4,
      tips: [
        "The 'temple is closed today' tuk-tuk scam is the classic. It isn't closed.",
        "Ice in proper restaurants is fine — it's the bagged stuff to watch.",
        "Traffic is the actual danger. Crossings are a suggestion."
      ]
    },
    hidden_gems: [
      { name: "Talad Noi", type: "Neighbourhood", why: "Old machine-shop district turning into street art and tiny coffee bars. Walk it slow." },
      { name: "Wang Lang Market", type: "Market", why: "Where Thonburi locals eat. No English menus, half the price of anywhere central." },
      { name: "Bang Krachao", type: "Escape", why: "The green lung — a jungle island a boat ride across the river. Rent a bike, get lost." }
    ],
    food: {
      must_try: [
        { name: "Boat noodles", note: "Tiny bowls, order four. Victory Monument is the spot." },
        { name: "Khao soi", note: "Northern, not native, but the best bowls are here now." },
        { name: "Mango sticky rice", note: "Only worth it in mango season, Apr–Jun. Accept no frozen mango." }
      ],
      budget: "฿60 street / ฿300 sit-down",
      note: "The best food has a plastic stool and no sign."
    },
    local_tips: [
      "Carry small notes. No one breaks a ฿1000 at a food cart.",
      "Wai back if someone wais you, but don't initiate it with staff.",
      "7-Eleven is a food group here. The toasties are unironically good.",
      "Grab (the app) ends every tuk-tuk argument before it starts.",
      "The Chao Phraya Tourist Boat (blue flag) is ฿200 for a day pass. The express boat (orange flag) is ฿15 per stop — locals only, no commentary, gets you there faster.",
      "Chatuchak Weekend Market has 15,000 stalls. Section 26 is vintage clothing, section 7 is ceramics. Download the Chatuchak Guide app or you'll walk the same rows four times.",
      "Sam Yan Mitrtown's basement food court (open until 3am on weekends) is where Bangkok's culinary school graduates test dishes. Prices are market-stall but the quality is restaurant.",
      "Silom Soi 4 is the city's oldest LGBT+ bar strip — welcoming to everyone, cheaper than Thonglor, and open until the sun comes up.",
      "The Jim Thompson House museum in Siam is a preserved 1960s teak complex on a khlong. Entrance ฿200, mandatory guided tour. The garden alone is worth it.",
      "Don Mueang (DMK) is Bangkok's second airport handling most budget routes. It's 45 minutes from the city centre with no rail link — factor in a ฿300–400 Grab."
    ],
    language_basics: [
      { en: "hello", local: "สวัสดี", pronunciation: "sah-wah-dee" },
      { en: "thank you", local: "ขอบคุณ", pronunciation: "kohp-kun" },
      { en: "yes", local: "ใช่", pronunciation: "chai" },
      { en: "no", local: "ไม่", pronunciation: "mai" },
      { en: "please", local: "กรุณา", pronunciation: "gah-roo-nah" },
      { en: "how much?", local: "เท่าไหร่?", pronunciation: "tao-rai" },
      { en: "excuse me", local: "ขอโทษ", pronunciation: "koh-toht" },
      { en: "goodbye", local: "ลาก่อน", pronunciation: "lah-gorn" }
    ]
  },
  lisbon: {
    tagline: "Sunlight and saudade.",
    vibe: "coastal",
    essentials: {
      currency: "Euro (€)",
      best_rate: "Multibanco ATMs, blue logo — skip the Euronet boxes",
      temp_range: "11–28°C",
      best_months: "Apr–Jun, Sep–Oct",
      language: "Portuguese",
      water: "Tap is fine",
      power: "Type C/F · 230V",
      tipping: "Round up, 5–10% if you loved it."
    },
    visa: { requirement: "Visa-free", duration: "90 / 180 days", notes: "Schengen 90-in-180 rule applies. Count your days across the whole zone." },
    transport: [
      { mode: "Trams", desc: "The 28 is gorgeous and packed with pickpockets. Ride the 12 instead." },
      { mode: "Metro", desc: "Cheap, clean, closes around 1am." },
      { mode: "On foot", desc: "Seven hills. Your calves will know. The funiculars are worth it." }
    ],
    safety: {
      overall: "Very safe",
      score: 5,
      tips: [
        "Pickpockets work the 28 tram and the Santa Justa lift queue. That's about it.",
        "Anyone offering you 'hash' on Rua Augusta is selling crushed bay leaves.",
        "Hills plus old tiles plus rain is lethal. Wear grip."
      ]
    },
    hidden_gems: [
      { name: "LX Factory", type: "Neighbourhood", why: "Old industrial complex under the bridge — bookshops, rooftops, no big crowds midweek." },
      { name: "Cemitério dos Prazeres", type: "Quiet", why: "A city of marble tombs with a view to the river. Strange, beautiful, empty." },
      { name: "Graça miradouro", type: "Viewpoint", why: "The sunset spot the 28 crowd skips. Bring a beer from the kiosk." }
    ],
    food: {
      must_try: [
        { name: "Pastel de nata", note: "Manteigaria over the famous Belém queue. Fight me." },
        { name: "Bifana", note: "Pork sandwich, mustard, a beer. Two euros, lunch sorted." },
        { name: "Tinned fish", note: "Not a gimmick. A proper conserveira is a religious experience." }
      ],
      budget: "€8 lunch / €20 dinner",
      note: "The tourist menu is a trap. Eat where the menu is only in Portuguese."
    },
    local_tips: [
      "The couvert (bread, olives) on your table isn't free. Wave it away if you don't want it.",
      "Ginjinha, sour cherry, in a chocolate cup near São Domingos. One euro.",
      "Uber and Bolt both work and undercut the taxis.",
      "Shops shut for lunch and most of Sunday. Plan around it.",
      "The MAAT (Museum of Art, Architecture and Technology) on the waterfront at Belém is excellent — architecture alone worth the trip, and the building is half the exhibit.",
      "Tasca do Chico in Mouraria does live fado on Tuesday and Wednesday nights — a converted old tasca, no stage, performers between tables. Book ahead, it's eight tables.",
      "Time Out Market (Mercado da Ribeira) is worth one visit for the pastéis de bacalhau at Zé da Mouraria's stall. Skip it after that.",
      "The 758 bus goes from Cais do Sodré to Cascais along the coast — €2.60 on Navegante card, one of the better coastal rides in Europe. Estoril and Cascais both worth an afternoon.",
      "Feira da Ladra (Thieves Market) runs Tuesday mornings and Saturday all day in Campo de Santa Clara. Azulejo tiles, old naval maps, vinyl — the good stuff is under the tables.",
      "Ler Devagar in LX Factory is a three-storey bookshop in a printing factory. Second floor has a flying bicycle installation and a café — go midweek to avoid the Instagram crowd."
    ],
    language_basics: [
      { en: "hello", local: "olá", pronunciation: "oh-lah" },
      { en: "thank you", local: "obrigado / obrigada", pronunciation: "oh-bree-gah-doo / oh-bree-gah-dah" },
      { en: "yes", local: "sim", pronunciation: "seem" },
      { en: "no", local: "não", pronunciation: "now" },
      { en: "please", local: "por favor", pronunciation: "poor fah-vor" },
      { en: "how much?", local: "quanto custa?", pronunciation: "kwahn-too koosh-tah" },
      { en: "excuse me", local: "com licença", pronunciation: "kon lee-sen-sah" },
      { en: "goodbye", local: "adeus", pronunciation: "ah-deh-oosh" }
    ]
  },

  amsterdam: {
    tagline: "Bikes, brown cafés, and no excuses for getting lost.",
    vibe: "urban",
    essentials: {
      currency: "Euro (€)",
      best_rate: "GWK Travelex at Centraal is acceptable; Geldmaat ATMs beat the exchange booths",
      temp_range: "3–22°C",
      best_months: "Apr–May (tulips, manageable crowds), Sep–Oct",
      language: "Dutch — but everyone speaks English",
      water: "Tap is some of the best in Europe",
      power: "Type C/F · 230V",
      tipping: "Round up, 5–10% if you liked it. Not expected.",
    },
    visa: { requirement: "Visa-free", duration: "90 / 180 days", notes: "Schengen 90-in-180 rule applies across the whole zone." },
    transport: [
      { mode: "Bike", desc: "Rent one from MacBike or Donkey Republic. Ride in the cycle lane, not the road, not the footpath. The locals will clip you if you wobble." },
      { mode: "Tram", desc: "GVB day pass covers the lot. Trams 2, 11, 12 cover the main tourist belt." },
      { mode: "On foot", desc: "The centre is 30 minutes across. Most things are closer than they look on the map." },
    ],
    safety: {
      overall: "Very safe",
      score: 4,
      tips: [
        "Bike theft is rampant. Use two locks — one through the frame, one through the wheel to a fixed point.",
        "The Red Light District is fine to walk through; ignore the touts offering guided tours.",
        "Watch for silent trams on the tracks — they move fast and are quiet.",
      ],
    },
    hidden_gems: [
      { name: "Jordaan", type: "Neighbourhood", why: "The real Amsterdam. Brown cafés, cheese shops, no tour groups at 9am. Walk the Elandsgracht canal." },
      { name: "FOAM Photography Museum", type: "Quiet", why: "Small, rotating shows, never crowded. Off the Keizersgracht. Two euros cheaper than the Rijksmuseum." },
      { name: "Brouwerij 't IJ", type: "Experience", why: "Craft brewery inside a windmill. Sunday afternoon pints with locals. Tram 3 to Funenkade." },
    ],
    food: {
      must_try: [
        { name: "Bitterballen", note: "The bar snack. Order at any brown café with a Heineken. Tis't Aepjen on Zeedijk for the atmosphere." },
        { name: "Stroopwafel from Albert Cuyp", note: "One warm off the press at the market. Not the airport tin." },
        { name: "Rijsttafel", note: "Dutch colonial legacy — Indonesian set feast. Tempo Doeloe on Utrechtsestraat is the institution." },
      ],
      budget: "€10 lunch / €25 dinner",
      note: "Anything on the main tourist squares (Leidseplein, Rembrandtplein) costs 30% more and tastes worse. Walk two streets back.",
    },
    local_tips: [
      "Ring the bell on your bike to warn pedestrians — don't shout, it's aggressive. One ring, move right.",
      "The I amsterdam letters are gone. The actual view is from the rooftop of the A'DAM Tower across the IJ.",
      "Coffeeshops require a Dutch I.D. or a Dutch weed pass now. The rules are in flux — check before going.",
      "Last trams run around midnight on weekdays, 2am weekends. After that it's night buses or Bolt.",
    ],
    language_basics: [],
  },

  reykjavik: {
    tagline: "Expensive, small, and stranger than you expect.",
    vibe: "coastal",
    essentials: {
      currency: "Icelandic Króna (kr)",
      best_rate: "Landsbankinn ATMs in the city — never the airport Arion booth, which charges a flat fee plus spread",
      temp_range: "-3–14°C",
      best_months: "Jun–Aug (daylight, puffins, roads open); Dec–Feb (Northern Lights)",
      language: "Icelandic — English universally spoken",
      water: "Tap is glacier-filtered. The best you'll drink anywhere.",
      power: "Type C/F · 230V",
      tipping: "Not customary. Skip it.",
    },
    visa: { requirement: "Visa-free", duration: "90 / 180 days", notes: "Schengen zone. Counts across Denmark, Norway, Sweden too." },
    transport: [
      { mode: "Car rental", desc: "Essential for anything outside the city. Book early — summer stock runs out. A 4WD opens the interior F-roads." },
      { mode: "Strætó bus", desc: "Good for the city itself. App makes it usable. No night service." },
      { mode: "On foot", desc: "Reykjavik's centre is tiny. Laugavegur to Hallgrímskirkja in 15 minutes." },
    ],
    safety: {
      overall: "Extremely safe",
      score: 5,
      tips: [
        "Weather changes in hours. The mountain forecast app (veður.is) beats any general app.",
        "Never walk on black sand beaches near waves. The sneaker waves are genuinely deadly — signs mean it.",
        "Roads marked F on the map are mountain tracks. A normal car will bottom out or void the rental insurance.",
      ],
    },
    hidden_gems: [
      { name: "Grotta lighthouse", type: "Escape", why: "20-minute walk from central Reykjavik, usually empty. Arctic terns in summer, Northern Lights backdrop in winter." },
      { name: "Kolaportið flea market", type: "Market", why: "Saturdays only. Locals selling old jumpers, hákarl (fermented shark) if you dare, second-hand books in Icelandic." },
      { name: "Nauthólsvík geothermal beach", type: "Experience", why: "A man-made hot-spring lagoon on the sea. Free to enter. Locals swim here in February." },
    ],
    food: {
      must_try: [
        { name: "Skyr", note: "Not yoghurt — a strained dairy product. From any Bónus or Krónan supermarket. Vanilla, eat it with blueberries." },
        { name: "Lamb soup (kjötsúpa)", note: "Slow-cooked with root veg. Café Loki on Lokastígur opposite Hallgrímskirkja. One bowl and you don't need lunch." },
        { name: "Hot dog from Bæjarins Beztu", note: "The cart by the harbour. Crispy onion, raw onion, remoulade, mustard. That's it. That's the order." },
      ],
      budget: "kr 2,500 lunch / kr 6,000 dinner — Iceland is expensive, plan for it",
      note: "Supermarket (Bónus, yellow pig logo) is your best friend. A week of lunches from there saves enough for one good dinner out.",
    },
    local_tips: [
      "Northern Lights need clear skies and solar activity above KP2. The vedur.is app shows both forecasts on one screen.",
      "Most museums are free on specific days — check visitreykjavik.is, not individual sites.",
      "Book the Blue Lagoon months ahead if you want the standard lagoon. Myvatn Nature Baths in the north are as good and half the price.",
      "Alcohol is only sold in state Vínbúðin shops and restaurants. Supermarkets carry light beer only.",
    ],
    language_basics: [],
  },

  mexico_city: {
    tagline: "23 million people and somehow it works.",
    vibe: "urban",
    essentials: {
      currency: "Mexican Peso (MXN / $)",
      best_rate: "Cambio houses in Condesa/Roma (look for digital boards showing rates); never the airport cambios",
      temp_range: "7–26°C",
      best_months: "Nov–Apr (dry season)",
      language: "Spanish",
      water: "Never tap — ever. Bottled or purified only, including for teeth.",
      power: "Type A/B · 127V",
      tipping: "10–15% at restaurants is expected. 10 pesos to parking attendants. Always tip cash.",
    },
    visa: { requirement: "Visa-free", duration: "180 days", notes: "Tourist card (FMM) filled on the plane. Keep the physical copy — you hand it back on exit." },
    transport: [
      { mode: "Metro", desc: "Dirt cheap (MXN 5 a ride). Covers the whole city. Rush hour is brutal — watch your bags and pockets on lines 1, 2, 3." },
      { mode: "Uber", desc: "Works, well-priced, safer than street taxis for late nights. Set pickup precisely — drivers cancel if you're vague on location." },
      { mode: "Metrobús", desc: "BRT on main avenues. Prepay card (same as metro, separate card). The Insurgentes line is the main tourist spine." },
    ],
    safety: {
      overall: "Uneven — neighbourhoods matter",
      score: 3,
      tips: [
        "Condesa, Roma Norte, Polanco, Coyoacán — comfortable. Tepito, Doctores, Iztapalapa — avoid at night.",
        "Express kidnappings (secuestro exprés) use fake taxis. Always Uber, always confirm plate before getting in.",
        "Altitude is 2,240m. The first day takes it easy on you — the second one doesn't. Drink water, skip alcohol for 24 hours.",
      ],
    },
    hidden_gems: [
      { name: "Mercado de Medellín", type: "Market", why: "The neighbourhood market that Condesa residents actually shop at. Caribbean stalls, no tourist pricing, brilliant carnitas." },
      { name: "Xochimilco on a weekday", type: "Experience", why: "The famous trajinera boats without the Saturday chaos. Weekday morning: locals, flowers, quiet canals." },
      { name: "Colonia Doctores murals", type: "Neighbourhood", why: "The working-class area south of Centro has some of the best street murals in the city. Taxi in, taxi out." },
    ],
    food: {
      must_try: [
        { name: "Tacos al pastor", note: "El Huequito on Bolívar in Centro — the original, since 1959. Go at lunch, queue is short, the spit is turning." },
        { name: "Chilaquiles", note: "Rojos or verdes. Any market stall at 9am. The chilaquiles at Mercado de Medellín are MXN 60 and worth every peso." },
        { name: "Mezcal at a cantina", note: "La Ciguena on Álvaro Obregón — old-school cantina, house mezcal, free botanas with every drink. That's how it works." },
      ],
      budget: "MXN 80–150 street / MXN 400–800 restaurant",
      note: "The cheapest food is the best food. Eat where the market stall has a plastic stool and a handwritten menu.",
    },
    local_tips: [
      "Altitude hits hard. No vigorous activity day one, more water than you think, skip the alcohol until acclimatised.",
      "Street food is safe if the stall is busy and the oil is hot. Don't eat from stalls with empty pots.",
      "Earthquake drill noise (siren from speakers) is not an actual earthquake warning. The actual warning sound is different.",
      "The peso slang: 'lana' (money), 'feria' (coins), 'varo' (a peso). Asking 'cuánto?' at a market expects an answer in pesos, not MXN.",
    ],
    language_basics: [],
  },

  hanoi: {
    tagline: "Motorbikes and pho at 6am.",
    vibe: "urban",
    essentials: {
      currency: "Vietnamese Dong (₫)",
      best_rate: "Techcombank or Vietcombank ATMs — the highest limit, lowest fee. Never exchange at the airport Vietcombank arrivals desk.",
      temp_range: "17–38°C — big seasonal range",
      best_months: "Oct–Nov and Mar–Apr (dry, mild)",
      language: "Vietnamese — English in tourist areas only",
      water: "Bottled only. Even the hotels filter their own supply.",
      power: "Type A/C · 220V",
      tipping: "Not traditional, increasingly expected in tourist spots. Leave ₫20,000–50,000 at sit-down restaurants.",
    },
    visa: { requirement: "Visa-free for many nationalities — check yours. GB: 45-day visa-free.", duration: "45 days (GB)", notes: "E-visa on evisa.xuatnhapcanh.gov.vn for those who need it. The official site is the one to use — don't pay a middleman." },
    transport: [
      { mode: "Grab (motorbike)", desc: "Fastest, cheapest, mildly terrifying. Helmet provided. The standard way locals move." },
      { mode: "Grab (car)", desc: "For luggage or if motorbikes aren't your thing. Same app, more comfortable." },
      { mode: "Walking", desc: "The Old Quarter is 1km across. Everything in it is walkable. The pavement is the motorbike's parking spot — walk on the road edge." },
    ],
    safety: {
      overall: "Safe, petty theft watch",
      score: 4,
      tips: [
        "Bag snatching from motorbikes is common on the Old Quarter edges. Bags on the kerb side, not road side.",
        "Cross the road slowly and steadily — the motorbikes flow around you. Don't sprint or stop suddenly.",
        "The scam at Hoan Kiem Lake: someone offers a free photo then demands money for it. The answer is no.",
      ],
    },
    hidden_gems: [
      { name: "Dong Xuan Market upper floors", type: "Market", why: "The ground floor is tourist trinkets. Floors two and three are where locals buy wholesale goods, fabric, kitchen equipment. A different city." },
      { name: "West Lake (Tây Hồ) at dawn", type: "Escape", why: "The neighbourhood around the lake wakes up early — tai chi, pho carts, lotus ponds. Walk the causeway at 6am." },
      { name: "Phùng Hưng mural street", type: "Neighbourhood", why: "A colonial-era overpass painted with old Hanoi life by local artists in 2017. Free, quiet, worth the walk." },
    ],
    food: {
      must_try: [
        { name: "Pho ga (chicken pho)", note: "Pho Ga Nguyen Son on Nguyen Son street — been open since 1969, opens at 6am, closes when sold out. Take a xe om (motorbike taxi) to find it." },
        { name: "Bun cha", note: "Obama ate it here with Bourdain — Bun Cha Huong Lien on Le Van Huu. Grilled pork, vermicelli, broth. Lunch only." },
        { name: "Egg coffee (Cà phê trứng)", note: "Giang Café on Nguyen Huu Huan — the originator since 1946. A whipped egg yolk foam on Vietnamese robusta. Strange, brilliant." },
      ],
      budget: "₫30,000–80,000 street / ₫200,000 sit-down",
      note: "If the restaurant has an English menu and photos, you're paying tourist prices. Same food, two streets back, half the price.",
    },
    local_tips: [
      "Prices for foreigners are often double. Ask 'bao nhieu?' (how much?) before agreeing to anything — taxis, haircuts, fruit.",
      "The Old Quarter streets are named after the goods once sold there. Hang Gai = silk, Hang Dao = dye. The pattern still holds.",
      "Local SIM at the airport — Viettel or Vietnamobile. ₫200,000 for 30 days of data. Do it before leaving the terminal.",
      "Beer bia hoi (fresh draught) is ₫5,000–10,000 a glass. The plastic stools on the pavement corner at Ta Hien street are the social institution.",
    ],
    language_basics: [],
  },

  porto: {
    tagline: "Tiles, hills, and port wine at 11am.",
    vibe: "coastal",
    essentials: {
      currency: "Euro (€)",
      best_rate: "Multibanco ATMs (the national network, blue logo) — skip the Euronet and Cardtronics machines",
      temp_range: "9–26°C",
      best_months: "May–Jun, Sep–Oct",
      language: "Portuguese",
      water: "Tap is fine",
      power: "Type C/F · 230V",
      tipping: "Round up or 5–10%. Not obligatory but appreciated.",
    },
    visa: { requirement: "Visa-free", duration: "90 / 180 days", notes: "Schengen 90-in-180. You've already counted any Lisbon days." },
    transport: [
      { mode: "Metro", desc: "Line E from the airport to the centre in 30 minutes. Clean, frequent, covers most things." },
      { mode: "Tram 1", desc: "Old wooden tram along the Douro to Foz. Genuinely scenic. Buy from the driver (cheaper than the tourist booth)." },
      { mode: "On foot", desc: "Porto is hills. Going down is pleasant. Going back up, less so. Funicular between Batalha and Bonfim saves the worst climb." },
    ],
    safety: {
      overall: "Very safe",
      score: 5,
      tips: [
        "The main pickpocket zone is Ribeira and the Lello bookshop queue. Front pocket, no phone out.",
        "The bookshop (Livraria Lello) requires a ticket (€5, deductible from purchases). Skip the queue if you just want the photo — the interior is not that special on a Saturday.",
        "Cobblestone hills plus rain = slippery. Grip shoes, not fashion shoes.",
      ],
    },
    hidden_gems: [
      { name: "Miradouro da Vitória", type: "Viewpoint", why: "Best view of the Dom Luís bridge and Gaia with zero tourist crowds. A terrace and a beer from the kiosk." },
      { name: "Matosinhos", type: "Neighbourhood", why: "Porto's working fishing port, 20 minutes on the metro. The grilled fish restaurants on Rua Heróis de França serve what came in that morning. Half the price, twice the quality of Ribeira." },
      { name: "Garagem de Livreiros", type: "Market", why: "Saturday second-hand book and record market in a garage near Cedofeita. No English, all local, rare finds." },
    ],
    food: {
      must_try: [
        { name: "Francesinha", note: "The city's hangover cure: bread, cured meat, sausage, steak, cheese, covered in a beer-and-tomato sauce with a fried egg on top. Café Santiago on Rua Passos Manuel — the one worth the queue." },
        { name: "Bacalhau à Gomes de Sá", note: "The Porto version of salt cod — with potatoes, onion, olives, egg. Tasca do Chico in Cedofeita, lunch only." },
        { name: "Rabelo boat port wine tasting", note: "Not a restaurant, a ritual. Cross to Vila Nova de Gaia, walk into any lodge, ask for a tasting flight. Ramos Pinto and Kopke are less crowded than Sandeman." },
      ],
      budget: "€9 lunch / €22 dinner",
      note: "The tourist menu at Ribeira is a trap. Anything with a QR code and photos is priced for visitors.",
    },
    local_tips: [
      "Couvert (bread and appetisers on the table) is not free. Send it back if you don't want it — the charge is automatic.",
      "The Andante card works on metro, buses and trams. One card, one system, no faff.",
      "Porto closes early — dinner before 9pm is fine, most kitchens stop by 10:30.",
      "The Douro valley wine region is 1.5 hours east by train. Pinhão for a day trip; one of the world's great train rides along the river.",
    ],
    language_basics: [],
  },

  oaxaca: {
    tagline: "Mezcal, mole, and more colonial courtyards than you can finish.",
    vibe: "historic",
    essentials: {
      currency: "Mexican Peso (MXN / $)",
      best_rate: "Banorte or BBVA ATMs in the centre — the Zócalo ATMs charge more. Never cambio booths near the bus terminal.",
      temp_range: "10–28°C (altitude 1,500m — cool evenings)",
      best_months: "Nov–Apr",
      language: "Spanish (and Zapotec in the villages)",
      water: "Never tap. Garrafón (big dispenser bottle from the shop) for the room. Bottled for everything else.",
      power: "Type A/B · 127V",
      tipping: "10–15% at restaurants. 10 pesos to taxi drivers for short rides. Always cash.",
    },
    visa: { requirement: "Visa-free", duration: "180 days", notes: "Same FMM tourist card as any Mexico entry. Keep the carbon copy." },
    transport: [
      { mode: "On foot", desc: "The historic centre is walkable — 30 minutes corner to corner. The Zócalo to Monte Albán is not." },
      { mode: "Colectivos", desc: "Shared minibuses to surrounding villages. MXN 15–30. Flagged from the mercado area. No app — ask where the one for your village departs." },
      { mode: "Taxi", desc: "Fixed rates for most routes. Agree the price before getting in." },
    ],
    safety: {
      overall: "Safe in the centre",
      score: 4,
      tips: [
        "The centre and Jalatlaco neighbourhood are fine at night. Avoid wandering unlit streets south of the Periférico.",
        "Day of the Dead (early Nov) is genuinely beautiful but brings big crowds and higher prices. Book months ahead if intentional.",
        "Political blockades (plantones) sometimes close streets for days. They're not dangerous to tourists but plan for flexibility.",
      ],
    },
    hidden_gems: [
      { name: "Mercado de Abastos on a Saturday", type: "Market", why: "The real market where Oaxacans shop. Bigger, louder, cheaper than the tourist Mercado 20 de Noviembre. Go for the tlayuda stalls in the back." },
      { name: "Hierve el Agua", type: "Escape", why: "Petrified mineral waterfalls and natural infinity pools above the valley. Two hours by colectivo. Early morning before the groups arrive." },
      { name: "Barrio de Jalatlaco", type: "Neighbourhood", why: "The quietest, most photogenic neighbourhood. Flower-hung alleyways and the best mezcalerías away from the tourist circuit." },
    ],
    food: {
      must_try: [
        { name: "Tlayuda", note: "The Oaxacan open tostada — black bean paste, asiento (unrefined lard), quesillo (string cheese), chapulines (crickets optional). From a market stall, not a restaurant." },
        { name: "Mole negro", note: "The city's flagship sauce — 30+ ingredients, three hours minimum. Restaurante Los Pacos on Avenida Armenia for the full version." },
        { name: "Mezcal at a palenque", note: "Skip the tourist bars. Take a colectivo to Matatlán (Mezcal capital of the world) and buy direct from a distillery. MXN 200 for a 375ml bottle of something extraordinary." },
      ],
      budget: "MXN 70–120 market / MXN 350–700 restaurant",
      note: "Chocolate is a food group here. The Mercado 20 de Noviembre chocolate vendors grind it fresh — buy a bag, get the paste, make your own mole later.",
    },
    local_tips: [
      "Mezcal at altitude is not the same as mezcal at sea level. Start slow.",
      "Village markets (tianguis) are on rotating days — San Pablo Villa de Mitla on Tuesday, Tlacolula on Sunday. Worth the colectivo ride.",
      "Artisan work in the villages is priced for haggling — politely. Teotitlán del Valle for rugs, San Bartolo Coyotepec for black clay.",
      "Monte Albán (the Zapotec ruins above the city) opens at 8am. Go then — by 11am the coach tours arrive and the heat builds.",
    ],
    language_basics: [],
  },

  paris: {
    tagline: "Everything you've heard is true — the city's just indifferent about it.",
    vibe: "urban",
    essentials: {
      currency: "Euro (€)",
      best_rate: "La Banque Postale or BNP Paribas ATMs. The Euronet machines near tourist sites charge a flat 5€ on top of the spread.",
      temp_range: "3–25°C",
      best_months: "Apr–Jun, Sep–Oct",
      language: "French — the effort of attempting a few words is disproportionately rewarded",
      water: "Tap is fine and cold",
      power: "Type C/E · 230V",
      tipping: "Service is included by law (15%). Leave a euro or two if you were happy. Never expected.",
    },
    visa: { requirement: "Visa-free", duration: "90 / 180 days", notes: "Schengen zone. Your whole Europe trip counts against the 90 days." },
    transport: [
      { mode: "Métro", desc: "The fastest way everywhere. Line 1 (La Défense to Vincennes) and Line 4 cover most things. Get a Navigo Easy card — cheaper than individual tickets, works on buses too." },
      { mode: "RER B", desc: "Airport (CDG) to city centre in 35 minutes, €11.80. Ignore anyone offering fixed-price 'taxi' service inside the terminal." },
      { mode: "Walking", desc: "Between arrondissements is rarely more than 25 minutes. The Marais to Notre-Dame is a 10-minute walk through streets better than the destination." },
    ],
    safety: {
      overall: "Safe, pickpockets are the issue",
      score: 4,
      tips: [
        "The Eiffel Tower and Champs-Élysées pickpocket teams work in groups. One distracts, others lift. Zipped bags on the front, phone in a pocket you can feel.",
        "The 'petition for the deaf' and 'gold ring on the floor' scams are at every major monument. Ignore and walk.",
        "Périphérique suburbs are a different city. The 18th arrondissement around Barbès is fine by day; less so late at night.",
      ],
    },
    hidden_gems: [
      { name: "Promenade Plantée", type: "Escape", why: "An elevated park on an old railway viaduct through the 12th. The NYC High Line concept, done 20 years earlier. Empty on a weekday morning." },
      { name: "Marché d'Aligre", type: "Market", why: "The working-class food market the 12th arrondissement actually shops at. Open mornings except Monday. Cheaper and more honest than any covered market tourists visit." },
      { name: "Sainte-Chapelle", type: "Quiet", why: "The Gothic stained glass chapel on the Île de la Cité — same island as Notre-Dame. Fewer people, shorter queue, more beautiful. Book online to skip the security line." },
    ],
    food: {
      must_try: [
        { name: "Croissant from a proper boulangerie", note: "Du Pain et des Idées in the 10th (opens 7am) or Sébastien Gaudard near the Palais Royal. The difference from a supermarket one is not subtle." },
        { name: "Steak-frites at a zinc bar", note: "Le Relais de l'Entrecôte has no menu — it's steak frites and the walnut salad and that's it. No reservation, queue at opening (noon, 7pm)." },
        { name: "Couscous royal", note: "The true Parisian comfort food. Le Souk in the Marais or Waly Fay in Oberkampf — Maghrebi-run, the real thing." },
      ],
      budget: "€12 lunch / €30 dinner",
      note: "The lunch 'formule' (starter + main or main + dessert) at any non-tourist restaurant is the best-value eating in the city. Used by everyone who works nearby.",
    },
    local_tips: [
      "Bonjour first, always. Walking into a shop without saying it is a social error, not a minor one.",
      "The Louvre and Musée d'Orsay are closed on Tuesdays and Mondays respectively. The Centre Pompidou on Tuesday. Check before going.",
      "Paris Plages turns the Seine banks into a beach in July–August. Not a beach, exactly, but a pleasant way to sit by the river without a restaurant charge.",
      "Vélib' (city bike share) is cheap and covers every arrondissement. Electric models are heavier but the hills become irrelevant.",
      "The Palais Royal garden is free, always open, almost always peaceful — a colonnaded square in the centre of the city that most tourists walk past without entering.",
      "Belleville has the best street art in Paris — the Rue Dénoyez alley is repainted weekly by local artists. Also where to find the city's most interesting natural wine bars.",
      "Marché des Enfants Rouges (Rue de Bretagne, 3rd) is the oldest covered market in Paris. Still a working food market — Moroccan tagine and Japanese bento side by side. Tuesday–Sunday, closes at 2pm.",
      "Église Saint-Étienne-du-Mont on the left bank has Pascal and Racine buried inside and a rare surviving rood screen. Never crowded, completely free, architecturally more interesting than Notre-Dame.",
      "Shakespeare and Company on Rue de la Bûcherie has a first editions room upstairs that's always open. They'll let you read anything — it's a library as much as a shop.",
      "Canal Saint-Martin on a Sunday morning: the roads close to cars, locals set up pétanque, the cafés open at 9am. Chez Prune on the corner is the benchmark."
    ],
    language_basics: [
      { en: "hello", local: "bonjour", pronunciation: "bon-zhoor" },
      { en: "thank you", local: "merci", pronunciation: "mehr-see" },
      { en: "yes", local: "oui", pronunciation: "wee" },
      { en: "no", local: "non", pronunciation: "noh" },
      { en: "please", local: "s'il vous plaît", pronunciation: "seel voo pleh" },
      { en: "how much?", local: "combien?", pronunciation: "kom-byah" },
      { en: "excuse me", local: "excusez-moi", pronunciation: "ex-koo-zay mwah" },
      { en: "goodbye", local: "au revoir", pronunciation: "oh ruh-vwahr" }
    ]
  },

  barcelona: {
    tagline: "Catalonia first, Spain second, tourist last.",
    vibe: "coastal",
    essentials: {
      currency: "Euro (€)",
      best_rate: "CaixaBank and Bankia ATMs. The exchange booths on Las Ramblas are the worst rate you'll find in Europe.",
      temp_range: "9–28°C",
      best_months: "Apr–Jun, Sep–Oct",
      language: "Catalan and Spanish — both work equally, neither is offensive to try",
      water: "Tap is safe but tastes of chlorine. Locals drink bottled for preference.",
      power: "Type C/F · 230V",
      tipping: "Not expected. Leave coins if you liked it. 5–10% at a nice restaurant.",
    },
    visa: { requirement: "Visa-free", duration: "90 / 180 days", notes: "Schengen zone. Already counted if you've been in France." },
    transport: [
      { mode: "Metro", desc: "T-Casual (10-trip card) is the standard. Lines L2, L3, L4 cover almost everything. Avoid the tourist hop-on-hop-off bus." },
      { mode: "On foot", desc: "The Gothic Quarter to El Born is 10 minutes. Barceloneta beach to the Sagrada Família is 45 — take the metro." },
      { mode: "Night bus (Nitbus)", desc: "Runs all night when the metro doesn't (roughly midnight–5am). Not as fast but worth knowing." },
    ],
    safety: {
      overall: "Safe, pickpockets everywhere",
      score: 3,
      tips: [
        "Las Ramblas is the highest pickpocket density in Europe. Every traveller who gets robbed in Barcelona got robbed there or on the metro.",
        "Scammers set up games (shell game, three-card monte) with crowd accomplices. The crowd is part of the scam.",
        "The thief's move on the metro is to block the door, take the bag in the gap when the doors close. Stand away from doors with bags.",
      ],
    },
    hidden_gems: [
      { name: "Gràcia neighbourhood", type: "Neighbourhood", why: "The village within the city. Low buildings, neighbourhood squares with actual locals, no coaches. The Mercat de l'Abaceria on Saturday morning." },
      { name: "Montjuïc cemetery", type: "Quiet", why: "An extraordinary neoclassical necropolis on the hillside. Elaborate vaults, sea views, always empty. Take the cable car up." },
      { name: "Palau de la Música Catalana", type: "Experience", why: "Domènech i Montaner's concert hall is wilder than the Sagrada Família and almost nobody goes. Book a 50-minute guided tour. The skylit ceiling is the moment." },
    ],
    food: {
      must_try: [
        { name: "Pa amb tomàquet", note: "Bread rubbed with tomato and olive oil. The Catalan staple. Every restaurant serves it — it's the bread course here. A good signal: if they make it at the table, they know what they're doing." },
        { name: "Calcots with romesco", note: "Spring onions grilled over coals, dipped in romesco. January–March only, a true seasonal dish. Els Pescadors in Poblenou if it's the season." },
        { name: "Vermouth at a bodega", note: "The Saturday ritual: vermut before lunch at a bodega (Bar Calders in Sant Antoni, Bar Marsella in the Gothic). Order it with olives and a bit of air-dried sausage." },
      ],
      budget: "€11 lunch / €28 dinner",
      note: "The menú del día (lunch menu, 3 courses) at a non-tourist restaurant is €13–16 including wine. The best-value eating in the city, used by everyone who works there.",
    },
    local_tips: [
      "The Sagrada Família requires a timed entry ticket booked weeks ahead in peak season. There is no walk-up queue worth joining.",
      "Lunch is 2–4pm, dinner 9–11pm. Showing up at 7pm for dinner in a local restaurant is either an empty room or a polite refusal.",
      "Catalan independence sentiment is real and complex. Don't say 'Spain is beautiful' to mean Barcelona — they'll correct you.",
      "Sant Pau Art Nouveau Site (the old hospital by the same architect as Palau de la Música) is 10 minutes from the Sagrada Família and has a fraction of the crowd.",
    ],
    language_basics: [],
  },

  new_york: {
    tagline: "Louder, bigger, and cheaper than you think — if you know where.",
    vibe: "urban",
    essentials: {
      currency: "US Dollar ($)",
      best_rate: "Chase or Citibank ATMs for the lowest foreign fees. Currency exchange booths are universally worse.",
      temp_range: "-4–30°C (real range: brutal winter, humid summer)",
      best_months: "Apr–Jun, Sep–Nov",
      language: "English, plus basically everything else",
      water: "Tap is excellent — among the best in the US. Always fine.",
      power: "Type A/B · 120V",
      tipping: "Non-negotiable. 18–20% at restaurants, 15% taxis/rideshare, $1–2 per drink at bars. Not tipping is remembered and resented.",
    },
    visa: { requirement: "ESTA required for most European nationalities — apply 72hrs before travel", duration: "90 days", notes: "ESTA is $21 via the official CBP website (esta.cbp.dhs.gov). Don't use third-party ESTA services — they charge $60+ for the same form." },
    transport: [
      { mode: "Subway", desc: "OMNY contactless payment works everywhere now — tap your card, same as London. $2.90 a ride, unlimited transfers within 2 hours. The A/C/E, 1/2/3 and 4/5/6 cover most of Manhattan." },
      { mode: "Walking", desc: "Manhattan's grid is the original app. 20 blocks = 1 mile north-south. Most crosstown blocks are shorter. Below 14th St the grid breaks — check the map." },
      { mode: "Lyft/Uber", desc: "More expensive than the subway but essential for outer boroughs or late nights. Surge pricing during rush hour is real." },
    ],
    safety: {
      overall: "Generally safe, neighbourhood-dependent",
      score: 4,
      tips: [
        "Don't stand at the subway platform edge reading your phone. Platform doors don't exist — and it's a real risk, not a dramatic one.",
        "Midtown is safe but loud and expensive. The outer boroughs (Brooklyn, Queens, The Bronx) are where people actually live — and the food is better.",
        "The 'CD sale' and 'mixtape' approach on Times Square. The CD is free until it isn't. 'Just for a donation.' Walk and don't engage.",
      ],
    },
    hidden_gems: [
      { name: "The High Line west end at sunset", type: "Escape", why: "The elevated park is crowded midday. The section between 30th and 34th Streets at 7pm on a weekday is empty, and the views over the Hudson and Hell's Kitchen are the city's best." },
      { name: "Jackson Heights, Queens", type: "Neighbourhood", why: "The most ethnically diverse neighbourhood on earth (genuinely — UNESCO said so). Roosevelt Avenue at lunch: Colombian, Nepali, Bangladeshi, Mexican in a single block. Subway 7 train to 74th St." },
      { name: "The Noguchi Museum, Long Island City", type: "Quiet", why: "Isamu Noguchi's studio turned into a serene sculpture garden in Queens. Closed Tuesdays. A 15-minute subway ride from Midtown and always uncrowded." },
    ],
    food: {
      must_try: [
        { name: "Pizza slice from Di Fara or Prince St Pizza", note: "Di Fara in Midwood, Brooklyn (cash only, $5 a slice, expect a wait). Prince St Pizza in NoLIta for the Spicy Spring. Both are the argument for why NYC pizza is a different food from everywhere else." },
        { name: "Bagel from Russ & Daughters", note: "On Houston St in the Lower East Side since 1914. The lox and cream cheese on a bagel is the correct order. Go at 9am, not noon." },
        { name: "Soup dumplings in Flushing", note: "The 7 train to Main St–Flushing. Golden Shopping Mall basement — Joe's Shanghai or the New World Mall food court. $10 for a dozen xiao long bao that would cost $28 in Manhattan." },
      ],
      budget: "$15 lunch / $40–60 dinner — NYC is expensive, plan it",
      note: "The hack: almost every good NYC restaurant has a lunch version of their dinner menu at half the price. Make lunch the big meal.",
    },
    local_tips: [
      "Jaywalking is legal in New York now — you can cross on red if it's clear. Locals have always done it. Wait for the signal if you're unsure of the flow.",
      "The MetroCard is being phased out for OMNY tap-to-pay. Your contactless Visa/Mastercard works everywhere a MetroCard does.",
      "Museum tips: MoMA is free Friday evenings after 5:30pm. The Met has a 'suggested' admission — you can pay less. The Frick is under renovation until 2025 — check if it's open.",
      "New Yorkers don't say 'the 4 train' — they say 'the 4'. 'How do I get to Times Square?' gets you a subway line number, not directions. Have the OMNY map open.",
    ],
    language_basics: [],
  },
};

export const SEED_CITIES = [
  { id: 'city_tokyo', name: 'Tokyo', country: 'Japan', colour: '#2d3a8c', guide: 'tokyo' },
  { id: 'city_bangkok', name: 'Bangkok', country: 'Thailand', colour: '#8c2d2d', guide: 'bangkok' },
  { id: 'city_lisbon', name: 'Lisbon', country: 'Portugal', colour: '#1a6b3c', guide: 'lisbon' },
  { id: 'city_amsterdam', name: 'Amsterdam', country: 'Netherlands', colour: '#d4840a', guide: 'amsterdam' },
  { id: 'city_reykjavik', name: 'Reykjavik', country: 'Iceland', colour: '#1a4a8c', guide: 'reykjavik' },
  { id: 'city_mexico_city', name: 'Mexico City', country: 'Mexico', colour: '#6b2d8c', guide: 'mexico_city' },
  { id: 'city_hanoi', name: 'Hanoi', country: 'Vietnam', colour: '#1a7a6b', guide: 'hanoi' },
  { id: 'city_porto', name: 'Porto', country: 'Portugal', colour: '#7a1a3c', guide: 'porto' },
  { id: 'city_oaxaca', name: 'Oaxaca', country: 'Mexico', colour: '#2d6b8c', guide: 'oaxaca' },
  { id: 'city_paris', name: 'Paris', country: 'France', colour: '#8c3d1a', guide: 'paris' },
  { id: 'city_barcelona', name: 'Barcelona', country: 'Spain', colour: '#6b1a6b', guide: 'barcelona' },
  { id: 'city_new_york', name: 'New York', country: 'United States', colour: '#2d2d8c', guide: 'new_york' },
];
