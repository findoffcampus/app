// DEV FIXTURES — not shipped to production.
//
// The 16 `housing` rows are REAL listings pulled from the MVP database, with
// real Cloudinary video, so the rebuild can be exercised against actual footage.
//
// Rows flagged `demo: true` are INVENTED marketplace goods. They exist so the
// non-housing categories, search, condition badges and the sold state can be
// built and tested before real sellers exist. Their video is borrowed from the
// housing clips — a "mattress" will show a room. Expected here; the whole file
// disappears once the Supabase source is wired.
//
// Timestamps are stored RELATIVE (createdAtDaysAgo, bumpedForHours) and resolved
// against Date.now() below, so "fresh" and "bumped" stay meaningful no matter
// how long this file sits in the repo. An earlier version hardcoded absolute
// epochs and silently went stale.

const RAW = [
  {
    "id": 8,
    "category": "housing",
    "title": "Self contain",
    "price": 100000,
    "priceUnit": "year",
    "condition": null,
    "area": "Campus Gate",
    "seller": "Admin",
    "sellerId": "s-admin",
    "verified": true,
    "tags": [],
    "leadCount": 1,
    "likeCount": 0,
    "viewCount": 21,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "pl4u4iilk2w7g8bcj1ws"
    },
    "demo": false,
    "createdAtDaysAgo": 3
  },
  {
    "id": 16,
    "category": "housing",
    "title": "Self Con",
    "price": 100000,
    "priceUnit": "year",
    "condition": null,
    "area": "Asherifa",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [
      "24/7 electricity",
      "gated compound",
      "5 minutes to campus gate",
      "24/7 security",
      "wardrope",
      "running water",
      "personal prepaid"
    ],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "fplhzwde6csyuaawhvql"
    },
    "demo": false,
    "createdAtDaysAgo": 4
  },
  {
    "id": 10,
    "category": "housing",
    "title": "Selfcon",
    "price": 450000,
    "priceUnit": "year",
    "condition": null,
    "area": "Asherifa ",
    "seller": "Xtra Homes",
    "sellerId": "s-xtra-homes",
    "verified": false,
    "tags": [
      "Borehole Water",
      "Gated Compound"
    ],
    "leadCount": 1,
    "likeCount": 0,
    "viewCount": 21,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "fi5lxwlzlogfz9dkoq4x"
    },
    "demo": false,
    "createdAtDaysAgo": 5,
    "bumpedForHours": 20
  },
  {
    "id": 14,
    "category": "housing",
    "title": "Self Contain",
    "price": 500000,
    "priceUnit": "year",
    "condition": null,
    "area": "Campus gate",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [
      "full working ac",
      "24/7 electricity",
      "starlink wifi",
      "gated compound",
      "wardrope",
      "personal prepaid",
      "runnig water",
      "big rooms"
    ],
    "leadCount": 1,
    "likeCount": 0,
    "viewCount": 21,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "lrv1ofm0prspmz4bfwxo"
    },
    "demo": false,
    "createdAtDaysAgo": 6
  },
  {
    "id": 9,
    "category": "housing",
    "title": "Single room",
    "price": 150000,
    "priceUnit": "year",
    "condition": null,
    "area": "Damiko",
    "seller": "Admin",
    "sellerId": "s-admin",
    "verified": true,
    "tags": [],
    "leadCount": 5,
    "likeCount": 0,
    "viewCount": 77,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "gv92gnglqzyvhloa0fql"
    },
    "demo": false,
    "createdAtDaysAgo": 7
  },
  {
    "id": 21,
    "category": "housing",
    "title": "Self Contain",
    "price": 200000,
    "priceUnit": "year",
    "condition": null,
    "area": "Eleweran",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [
      "running water",
      "electricity",
      "serene environment"
    ],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "gvsn4pi9hvsxanm6ceok"
    },
    "demo": false,
    "createdAtDaysAgo": 8
  },
  {
    "id": 11,
    "category": "housing",
    "title": "Selfcon ",
    "price": 350000,
    "priceUnit": "year",
    "condition": null,
    "area": "Asherifa ",
    "seller": "Xtra Homes",
    "sellerId": "s-xtra-homes",
    "verified": false,
    "tags": [
      "game",
      "food"
    ],
    "leadCount": 1,
    "likeCount": 0,
    "viewCount": 21,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "x1ik56go73m6bnmvob9x"
    },
    "demo": false,
    "createdAtDaysAgo": 9
  },
  {
    "id": 17,
    "category": "housing",
    "title": "Room Self",
    "price": 250000,
    "priceUnit": "year",
    "condition": null,
    "area": "Modomo",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [
      "wardrope",
      "running water",
      "POP"
    ],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "rkhfzazc3vl6ixwtddai"
    },
    "demo": false,
    "createdAtDaysAgo": 10
  },
  {
    "id": 20,
    "category": "housing",
    "title": "Room and parlour",
    "price": 1000000,
    "priceUnit": "year",
    "condition": null,
    "area": "Oni layout",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [
      "newly built",
      "serene environment",
      "electricity",
      "gated compound",
      "security"
    ],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "qe8iw5ttkg6qdzjdf3xx"
    },
    "demo": false,
    "createdAtDaysAgo": 11
  },
  {
    "id": 18,
    "category": "housing",
    "title": "Self Contain",
    "price": 600000,
    "priceUnit": "year",
    "condition": null,
    "area": "Opposite Campus Gate",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [
      "2 room for 1 prepaid",
      "Fenced compound",
      "POP",
      "Wardrope",
      "newly built",
      "very close to gate"
    ],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "kmhj5ivjssckrsu68sks"
    },
    "demo": false,
    "createdAtDaysAgo": 12
  },
  {
    "id": 19,
    "category": "housing",
    "title": "Self con",
    "price": 150000,
    "priceUnit": "year",
    "condition": null,
    "area": "Road 7",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [
      "electricity",
      "running water",
      "spacious"
    ],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "qjdxrv5hqah1laukckpf"
    },
    "demo": false,
    "createdAtDaysAgo": 13
  },
  {
    "id": 26,
    "category": "housing",
    "title": "2 Bedroom Flat",
    "price": 100000,
    "priceUnit": "year",
    "condition": null,
    "area": "Ede Road",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "wj9wkopqmgo4tukbxw5f"
    },
    "demo": false,
    "createdAtDaysAgo": 14
  },
  {
    "id": 23,
    "category": "housing",
    "title": "Self Con",
    "price": 200000,
    "priceUnit": "year",
    "condition": null,
    "area": "Asherifa",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "tuv7pieyprfgzpvwcsyf"
    },
    "demo": false,
    "createdAtDaysAgo": 15
  },
  {
    "id": 24,
    "category": "housing",
    "title": "Self Con",
    "price": 250000,
    "priceUnit": "year",
    "condition": null,
    "area": "Modomo",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "d96yhco62xgarr5cvnik"
    },
    "demo": false,
    "createdAtDaysAgo": 16
  },
  {
    "id": 22,
    "category": "housing",
    "title": "Standard Room En-suite",
    "price": 350000,
    "priceUnit": "year",
    "condition": null,
    "area": "Asherifa ",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "bpiqhwotkwtrqmz77ljd"
    },
    "demo": false,
    "createdAtDaysAgo": 17
  },
  {
    "id": 25,
    "category": "housing",
    "title": "Self Contain",
    "price": 200000,
    "priceUnit": "year",
    "condition": null,
    "area": "Damico",
    "seller": "Abey Properties",
    "sellerId": "s-abey-properties",
    "verified": false,
    "tags": [],
    "leadCount": 0,
    "likeCount": 0,
    "viewCount": 7,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "nftstiqvikuu84zejwaj"
    },
    "demo": false,
    "createdAtDaysAgo": 18
  },
  {
    "id": 1000,
    "category": "electronics",
    "title": "HP Pavilion laptop, 8GB RAM",
    "price": 145000,
    "priceUnit": "item",
    "condition": "fairly-used",
    "area": "Ede Road",
    "seller": "Tunde A.",
    "sellerId": "s-tunde-a",
    "verified": false,
    "tags": [
      "laptop",
      "hp",
      "8gb"
    ],
    "leadCount": 2,
    "likeCount": 25,
    "viewCount": 353,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "pl4u4iilk2w7g8bcj1ws"
    },
    "demo": true,
    "createdAtDaysAgo": 0
  },
  {
    "id": 1001,
    "category": "electronics",
    "title": "Infinix Hot 30 phone",
    "price": 78000,
    "priceUnit": "item",
    "condition": "fairly-used",
    "area": "Asherifa",
    "seller": "Bola O.",
    "sellerId": "s-bola-o",
    "verified": true,
    "tags": [
      "phone",
      "infinix",
      "android"
    ],
    "leadCount": 8,
    "likeCount": 6,
    "viewCount": 207,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "fplhzwde6csyuaawhvql"
    },
    "demo": true,
    "createdAtDaysAgo": 1
  },
  {
    "id": 1002,
    "category": "electronics",
    "title": "JBL bluetooth speaker",
    "price": 15500,
    "priceUnit": "item",
    "condition": "used",
    "area": "Asherifa",
    "seller": "Chidi N.",
    "sellerId": "s-chidi-n",
    "verified": false,
    "tags": [
      "speaker",
      "bluetooth",
      "jbl"
    ],
    "leadCount": 8,
    "likeCount": 13,
    "viewCount": 39,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "fi5lxwlzlogfz9dkoq4x"
    },
    "demo": true,
    "createdAtDaysAgo": 2
  },
  {
    "id": 1003,
    "category": "electronics",
    "title": "Ring light + tripod stand",
    "price": 9000,
    "priceUnit": "item",
    "condition": "new",
    "area": "Damico",
    "seller": "Ada E.",
    "sellerId": "s-ada-e",
    "verified": true,
    "tags": [
      "ringlight",
      "tripod"
    ],
    "leadCount": 6,
    "likeCount": 4,
    "viewCount": 143,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "lrv1ofm0prspmz4bfwxo"
    },
    "demo": true,
    "createdAtDaysAgo": 2,
    "bumpedForHours": 8
  },
  {
    "id": 1004,
    "category": "electronics",
    "title": "PS4 slim with 2 pads",
    "price": 165000,
    "priceUnit": "item",
    "condition": "fairly-used",
    "area": "Modomo",
    "seller": "Musa I.",
    "sellerId": "s-musa-i",
    "verified": false,
    "tags": [
      "ps4",
      "playstation",
      "console"
    ],
    "leadCount": 6,
    "likeCount": 3,
    "viewCount": 309,
    "status": "sold",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "gv92gnglqzyvhloa0fql"
    },
    "demo": true,
    "createdAtDaysAgo": 0
  },
  {
    "id": 1005,
    "category": "appliances",
    "title": "Small refrigerator, works perfectly",
    "price": 38000,
    "priceUnit": "item",
    "condition": "used",
    "area": "Campus Gate",
    "seller": "Ife K.",
    "sellerId": "s-ife-k",
    "verified": false,
    "tags": [
      "fridge",
      "refrigerator"
    ],
    "leadCount": 10,
    "likeCount": 40,
    "viewCount": 318,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "gvsn4pi9hvsxanm6ceok"
    },
    "demo": true,
    "createdAtDaysAgo": 1
  },
  {
    "id": 1006,
    "category": "appliances",
    "title": "Rechargeable standing fan",
    "price": 22000,
    "priceUnit": "item",
    "condition": "new",
    "area": "Modomo",
    "seller": "Tunde A.",
    "sellerId": "s-tunde-a",
    "verified": false,
    "tags": [
      "fan",
      "rechargeable",
      "standing"
    ],
    "leadCount": 9,
    "likeCount": 25,
    "viewCount": 45,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "x1ik56go73m6bnmvob9x"
    },
    "demo": true,
    "createdAtDaysAgo": 7
  },
  {
    "id": 1007,
    "category": "appliances",
    "title": "Gas cooker, 2 burner",
    "price": 18000,
    "priceUnit": "item",
    "condition": "used",
    "area": "Asherifa",
    "seller": "Bola O.",
    "sellerId": "s-bola-o",
    "verified": true,
    "tags": [
      "stove",
      "gas",
      "cooker"
    ],
    "leadCount": 8,
    "likeCount": 8,
    "viewCount": 168,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "rkhfzazc3vl6ixwtddai"
    },
    "demo": true,
    "createdAtDaysAgo": 13
  },
  {
    "id": 1008,
    "category": "appliances",
    "title": "Electric kettle 1.8L",
    "price": 4500,
    "priceUnit": "item",
    "condition": "new",
    "area": "Campus Gate",
    "seller": "Chidi N.",
    "sellerId": "s-chidi-n",
    "verified": false,
    "tags": [
      "kettle",
      "electric"
    ],
    "leadCount": 8,
    "likeCount": 7,
    "viewCount": 312,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "qe8iw5ttkg6qdzjdf3xx"
    },
    "demo": true,
    "createdAtDaysAgo": 0
  },
  {
    "id": 1009,
    "category": "appliances",
    "title": "Pressing iron",
    "price": 5500,
    "priceUnit": "item",
    "condition": "used",
    "area": "Modomo",
    "seller": "Ada E.",
    "sellerId": "s-ada-e",
    "verified": true,
    "tags": [
      "iron",
      "pressing"
    ],
    "leadCount": 10,
    "likeCount": 11,
    "viewCount": 72,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "kmhj5ivjssckrsu68sks"
    },
    "demo": true,
    "createdAtDaysAgo": 18
  },
  {
    "id": 1010,
    "category": "furniture",
    "title": "Mattress 6x6, fairly used",
    "price": 12000,
    "priceUnit": "item",
    "condition": "fairly-used",
    "area": "Modomo",
    "seller": "Musa I.",
    "sellerId": "s-musa-i",
    "verified": false,
    "tags": [
      "mattress",
      "foam",
      "6x6"
    ],
    "leadCount": 10,
    "likeCount": 12,
    "viewCount": 210,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "qjdxrv5hqah1laukckpf"
    },
    "demo": true,
    "createdAtDaysAgo": 3
  },
  {
    "id": 1011,
    "category": "furniture",
    "title": "Reading table and chair",
    "price": 16000,
    "priceUnit": "item",
    "condition": "used",
    "area": "Modomo",
    "seller": "Ife K.",
    "sellerId": "s-ife-k",
    "verified": false,
    "tags": [
      "table",
      "chair",
      "desk"
    ],
    "leadCount": 11,
    "likeCount": 4,
    "viewCount": 308,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "wj9wkopqmgo4tukbxw5f"
    },
    "demo": true,
    "createdAtDaysAgo": 1
  },
  {
    "id": 1012,
    "category": "furniture",
    "title": "Plastic wardrobe",
    "price": 8500,
    "priceUnit": "item",
    "condition": "used",
    "area": "Modomo",
    "seller": "Tunde A.",
    "sellerId": "s-tunde-a",
    "verified": false,
    "tags": [
      "wardrobe",
      "plastic"
    ],
    "leadCount": 3,
    "likeCount": 31,
    "viewCount": 368,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "tuv7pieyprfgzpvwcsyf"
    },
    "demo": true,
    "createdAtDaysAgo": 17
  },
  {
    "id": 1013,
    "category": "furniture",
    "title": "Bunk bed frame",
    "price": 35000,
    "priceUnit": "item",
    "condition": "used",
    "area": "Damico",
    "seller": "Bola O.",
    "sellerId": "s-bola-o",
    "verified": true,
    "tags": [
      "bunk",
      "bed",
      "frame"
    ],
    "leadCount": 12,
    "likeCount": 20,
    "viewCount": 258,
    "status": "sold",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "d96yhco62xgarr5cvnik"
    },
    "demo": true,
    "createdAtDaysAgo": 18
  },
  {
    "id": 1014,
    "category": "books",
    "title": "Organic Chemistry textbook",
    "price": 2500,
    "priceUnit": "item",
    "condition": "used",
    "area": "Damico",
    "seller": "Chidi N.",
    "sellerId": "s-chidi-n",
    "verified": false,
    "tags": [
      "textbook",
      "chemistry"
    ],
    "leadCount": 5,
    "likeCount": 19,
    "viewCount": 147,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "bpiqhwotkwtrqmz77ljd"
    },
    "demo": true,
    "createdAtDaysAgo": 0
  },
  {
    "id": 1015,
    "category": "books",
    "title": "GNS past questions bundle",
    "price": 1200,
    "priceUnit": "item",
    "condition": "used",
    "area": "Eleweran",
    "seller": "Ada E.",
    "sellerId": "s-ada-e",
    "verified": true,
    "tags": [
      "gns",
      "past",
      "questions"
    ],
    "leadCount": 12,
    "likeCount": 15,
    "viewCount": 61,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "nftstiqvikuu84zejwaj"
    },
    "demo": true,
    "createdAtDaysAgo": 18
  },
  {
    "id": 1016,
    "category": "books",
    "title": "Engineering drawing set",
    "price": 3500,
    "priceUnit": "item",
    "condition": "fairly-used",
    "area": "Ede Road",
    "seller": "Musa I.",
    "sellerId": "s-musa-i",
    "verified": false,
    "tags": [
      "drawing",
      "engineering"
    ],
    "leadCount": 8,
    "likeCount": 31,
    "viewCount": 195,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "pl4u4iilk2w7g8bcj1ws"
    },
    "demo": true,
    "createdAtDaysAgo": 14
  },
  {
    "id": 1017,
    "category": "books",
    "title": "Anatomy atlas, Netter",
    "price": 9000,
    "priceUnit": "item",
    "condition": "used",
    "area": "Ede Road",
    "seller": "Ife K.",
    "sellerId": "s-ife-k",
    "verified": false,
    "tags": [
      "anatomy",
      "netter",
      "medicine"
    ],
    "leadCount": 9,
    "likeCount": 4,
    "viewCount": 80,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "fplhzwde6csyuaawhvql"
    },
    "demo": true,
    "createdAtDaysAgo": 16
  },
  {
    "id": 1018,
    "category": "fashion",
    "title": "Nike sneakers, size 43",
    "price": 14000,
    "priceUnit": "item",
    "condition": "fairly-used",
    "area": "Damico",
    "seller": "Tunde A.",
    "sellerId": "s-tunde-a",
    "verified": false,
    "tags": [
      "sneakers",
      "nike",
      "shoes"
    ],
    "leadCount": 2,
    "likeCount": 21,
    "viewCount": 97,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "fi5lxwlzlogfz9dkoq4x"
    },
    "demo": true,
    "createdAtDaysAgo": 15
  },
  {
    "id": 1019,
    "category": "fashion",
    "title": "Ankara gown, size M",
    "price": 6500,
    "priceUnit": "item",
    "condition": "new",
    "area": "Damico",
    "seller": "Bola O.",
    "sellerId": "s-bola-o",
    "verified": true,
    "tags": [
      "ankara",
      "gown",
      "dress"
    ],
    "leadCount": 0,
    "likeCount": 4,
    "viewCount": 305,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "lrv1ofm0prspmz4bfwxo"
    },
    "demo": true,
    "createdAtDaysAgo": 18
  },
  {
    "id": 1020,
    "category": "fashion",
    "title": "Denim jacket",
    "price": 7500,
    "priceUnit": "item",
    "condition": "used",
    "area": "Ede Road",
    "seller": "Chidi N.",
    "sellerId": "s-chidi-n",
    "verified": false,
    "tags": [
      "jacket",
      "denim"
    ],
    "leadCount": 5,
    "likeCount": 22,
    "viewCount": 324,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "gv92gnglqzyvhloa0fql"
    },
    "demo": true,
    "createdAtDaysAgo": 15
  },
  {
    "id": 1021,
    "category": "other",
    "title": "Bicycle, road bike",
    "price": 45000,
    "priceUnit": "item",
    "condition": "used",
    "area": "Modomo",
    "seller": "Ada E.",
    "sellerId": "s-ada-e",
    "verified": true,
    "tags": [
      "bicycle",
      "bike"
    ],
    "leadCount": 12,
    "likeCount": 29,
    "viewCount": 55,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "gvsn4pi9hvsxanm6ceok"
    },
    "demo": true,
    "createdAtDaysAgo": 2
  },
  {
    "id": 1022,
    "category": "other",
    "title": "Gym dumbbells 10kg pair",
    "price": 19000,
    "priceUnit": "item",
    "condition": "used",
    "area": "Ede Road",
    "seller": "Musa I.",
    "sellerId": "s-musa-i",
    "verified": false,
    "tags": [
      "dumbbell",
      "gym",
      "weights"
    ],
    "leadCount": 7,
    "likeCount": 4,
    "viewCount": 51,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dkkyqtyei",
      "publicId": "x1ik56go73m6bnmvob9x"
    },
    "demo": true,
    "createdAtDaysAgo": 9
  },
  {
    "id": 1023,
    "category": "roommate",
    "title": "Roommate wanted, Asherifa",
    "price": 80000,
    "priceUnit": "year",
    "condition": null,
    "area": "Eleweran",
    "seller": "Ife K.",
    "sellerId": "s-ife-k",
    "verified": false,
    "tags": [
      "roommate",
      "asherifa"
    ],
    "leadCount": 9,
    "likeCount": 28,
    "viewCount": 165,
    "status": "available",
    "isApproved": true,
    "media": {
      "provider": "cloudinary",
      "cloud": "dthnmudwj",
      "publicId": "rkhfzazc3vl6ixwtddai"
    },
    "demo": true,
    "createdAtDaysAgo": 12
  }
];

const DAY = 86400000;
const HOUR = 3600000;

export const FIXTURE_LISTINGS = RAW.map((r) => {
  const { createdAtDaysAgo, bumpedForHours, ...rest } = r;
  return {
    ...rest,
    createdAt: Date.now() - createdAtDaysAgo * DAY,
    bumpedUntil: bumpedForHours ? Date.now() + bumpedForHours * HOUR : null,
  };
});
