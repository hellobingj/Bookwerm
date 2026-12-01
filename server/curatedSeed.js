import { LIBRARY_CONFIG } from './config.js';

function smplSearchUrl(title, author = '') {
  return `${LIBRARY_CONFIG.catalogBaseUrl}/v2/search?query=${encodeURIComponent(`${title} ${author}`.trim())}&searchType=smart`;
}

/**
 * Starter Family Book Log:
 * - Your 4-year-old's 7 real favorites (Loved ❤️ / Liked 👍)
 * - 35 vetted, zero-dud picks from NYT Best Kids (2016-2025), Barnes & Noble Best Picture Books,
 *   Caldecott Medal & Honor Winners, and exact matches to your 4-year-old's favorite authors & humor.
 */
function buildAllCuratedItems() {
  const today = new Date().toISOString().slice(0, 10);

  const raw = [
    // =========================================================================
    // 1. YOUR 4-YEAR-OLD'S STARTING FAVORITES
    // =========================================================================
    {
      title: 'Dragons Love Tacos',
      author: 'Adam Rubin',
      reader: '4-Year-Old',
      status: 'loved',
      source: 'Your Favorite',
      theme: 'Funny & Silly',
      notes: 'All-time favorite — loves silly dragons & spicy salsa chaos!',
      isbn: '9780803736801',
    },
    {
      title: 'How to Catch a Dinosaur',
      author: 'Adam Wallace',
      reader: '4-Year-Old',
      status: 'loved',
      source: 'Your Favorite',
      theme: 'Animals & Dinos',
      notes: 'Loves the entire "How to Catch a..." series!',
      isbn: '9781492680529',
    },
    {
      title: 'Grumpy Monkey',
      author: 'Suzanne Lang',
      reader: '4-Year-Old',
      status: 'loved',
      source: 'Your Favorite',
      theme: 'Feelings & Kindness',
      notes: 'Big favorite — expressive monkey & funny feelings story.',
      isbn: '9780553537864',
    },
    {
      title: 'I Am a Highly Dangerous Warrior!',
      author: "Raquel D'Apice",
      reader: '4-Year-Old',
      status: 'loved',
      source: 'Your Favorite',
      theme: 'Funny & Silly',
      notes: 'Current obsession! Bold, funny, high-energy warrior humor.',
      isbn: '9780593704301',
    },
    {
      title: 'Little Blue Truck',
      author: 'Alice Schertle',
      reader: '4-Year-Old',
      status: 'loved',
      source: 'Your Favorite',
      theme: 'Trucks & Things That Go',
      notes: 'Beloved classic — rhymes, animal sounds, helping friends.',
      isbn: '9780152056612',
    },
    {
      title: 'Goodnight, Goodnight, Construction Site',
      author: 'Sherri Duskey Rinker',
      reader: '4-Year-Old',
      status: 'liked',
      source: 'Your Favorite',
      theme: 'Bedtime & Cozy',
      notes: 'Liked the Construction Site books by Sherri Duskey Rinker.',
      isbn: '9780811877824',
    },
    {
      title: 'Dog Man',
      author: 'Dav Pilkey',
      reader: '4-Year-Old',
      status: 'liked',
      source: 'Your Favorite',
      theme: 'Early Graphic Novels',
      notes: 'Starting to get into Dog Man graphic novels!',
      isbn: '9780545581608',
    },

    // =========================================================================
    // 2. BARNES & NOBLE BEST PICTURE BOOKS & AWARDS (2022-2026)
    // =========================================================================
    {
      title: 'The Bakery Dragon',
      author: 'Devin Elle Kurtz',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'B&N Best Kids',
      theme: 'Funny & Silly',
      notes: '2025 B&N Picture Book Winner — tiny dragon who steals bread & bakes!',
      isbn: '9780593697993',
    },
    {
      title: 'If You Make a Call on a Banana Phone',
      author: 'Gideon Sterer',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'B&N Best Kids',
      theme: 'Funny & Silly',
      notes: 'B&N Picture Book Award Shortlist — pure goofy giggles.',
      isbn: '9780316565400',
    },
    {
      title: 'Knight Owl',
      author: 'Christopher Denise',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott & B&N',
      theme: 'Funny & Silly',
      notes: 'Caldecott Honor & B&N Best — tiny owl warrior outsmarts a dragon! Huge match for Dangerous Warrior.',
      isbn: '9780316310628',
    },
    {
      title: 'Knight Owl and Early Bird',
      author: 'Christopher Denise',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'B&N Best Kids',
      theme: 'Funny & Silly',
      notes: '2024 follow-up to Knight Owl — knight duty + silly sidekick.',
      isbn: '9780316570237',
    },
    {
      title: 'Broken',
      author: 'X. Fang',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT & B&N Best',
      theme: 'Feelings & Kindness',
      notes: '2025 NYT Best Illustrated & B&N Shortlist — hilarious, relatable story about accidentally breaking a cup.',
      isbn: '9781774885024',
    },
    {
      title: 'The Bad Seed',
      author: 'Jory John',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT & B&N Best',
      theme: 'Feelings & Kindness',
      notes: 'NYT Bestseller — funny expressive character arc just like Grumpy Monkey.',
      isbn: '9780062467768',
    },
    {
      title: 'The Cool Bean',
      author: 'Jory John',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT & B&N Best',
      theme: 'Feelings & Kindness',
      notes: 'NYT Bestseller — kindness & silliness from the Bad Seed team.',
      isbn: '9780062954527',
    },
    {
      title: 'The Day the Crayons Quit',
      author: 'Drew Daywalt',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT & B&N Best',
      theme: 'Funny & Silly',
      notes: 'NYT #1 Bestseller — hilarious grumpy letters from crayons.',
      isbn: '9780399255373',
    },
    {
      title: "We Don't Eat Our Classmates",
      author: 'Ryan T. Higgins',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT & B&N Best',
      theme: 'Animals & Dinos',
      notes: 'NYT Bestseller — T-Rex starting school tries not to snack on kids. Instant age-4 laugh riot.',
      isbn: '9781368003551',
    },
    {
      title: 'The Book with No Pictures',
      author: 'B. J. Novak',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT & B&N Best',
      theme: 'Funny & Silly',
      notes: 'NYT #1 Bestseller — forces grown-ups to say ridiculous words out loud.',
      isbn: '9780803741713',
    },

    // =========================================================================
    // 3. NYT BEST CHILDREN'S & ILLUSTRATED BOOKS (LAST 10 YEARS: 2016-2025)
    // =========================================================================
    {
      title: 'The Wall in the Middle of the Book',
      author: 'Jon Agee',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT Best Kids',
      theme: 'Funny & Silly',
      notes: '2018 NYT Best — clueless little knight + friendly ogre twist. Perfect for Dangerous Warrior fans!',
      isbn: '9780525555452',
    },
    {
      title: 'The Rock from the Sky',
      author: 'Jon Klassen',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT Best Kids',
      theme: 'Funny & Silly',
      notes: '2021 NYT Best — deadpan hilarious 5-part story about a turtle and a falling boulder.',
      isbn: '9781536215625',
    },
    {
      title: 'The Rabbit Listened',
      author: 'Cori Doerrfeld',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT Best Kids',
      theme: 'Feelings & Kindness',
      notes: '2018 NYT Best — gentle, comforting story about big feelings after a block tower falls.',
      isbn: '9780735229358',
    },
    {
      title: 'My Papi Has a Motorcycle',
      author: 'Isabel Quintero',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT Best Kids',
      theme: 'Trucks & Things That Go',
      notes: '2019 NYT Best — joyful neighborhood motorcycle ride with Dad.',
      isbn: '9780525553410',
    },
    {
      title: 'Milo Imagines the World',
      author: 'Matt de la Peña',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT Best Kids',
      theme: 'Feelings & Kindness',
      notes: '2021 NYT Best — subway ride full of vivid drawings & empathy.',
      isbn: '9780399549083',
    },
    {
      title: 'Fireworks',
      author: 'Matthew Burgess',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT Best Kids',
      theme: 'Bedtime & Cozy',
      notes: '2025 NYT Best Illustrated — luminous summer night & booming fireworks.',
      isbn: '9781534452220',
    },
    {
      title: 'Island Storm',
      author: 'Brian Floca',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'NYT Best Kids',
      theme: 'Early STEM',
      notes: '2025 NYT Best Children’s Book — thrilling storm adventure & cozy return home.',
      isbn: '9780823453542',
    },
    {
      title: 'We Are Water Protectors',
      author: 'Carole Lindstrom',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott & NYT',
      theme: 'Early STEM',
      notes: '2021 Caldecott Medal & NYT Bestseller — lyrical, brave earth-protector story.',
      isbn: '9781250203557',
    },

    // =========================================================================
    // 4. CALDECOTT MEDAL & HONOR WINNERS (LAST 10 YEARS)
    // =========================================================================
    {
      title: 'Hot Dog',
      author: 'Doug Salati',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott Winner',
      theme: 'Animals & Dinos',
      notes: '2023 Caldecott Medal Winner — fed-up little sausage dog escapes the hot city for the beach!',
      isbn: '9780593308431',
    },
    {
      title: 'Hello Lighthouse',
      author: 'Sophie Blackall',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott Winner',
      theme: 'Bedtime & Cozy',
      notes: '2019 Caldecott Medal Winner — gorgeous, cozy story of life inside a lighthouse.',
      isbn: '9780316362382',
    },
    {
      title: 'The Adventures of Beekle: The Unimaginary Friend',
      author: 'Dan Santat',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott Winner',
      theme: 'Feelings & Kindness',
      notes: 'Caldecott Medal Winner — brave little imaginary friend sails to the real world.',
      isbn: '9780316199988',
    },
    {
      title: 'Noodles on a Bicycle',
      author: 'Kyo Maclear',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott Winner',
      theme: 'Trucks & Things That Go',
      notes: '2025 Caldecott Honor — thrilling Tokyo bicycle noodle delivery balancing act!',
      isbn: '9780593706015',
    },
    {
      title: 'Locomotive',
      author: 'Brian Floca',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott Winner',
      theme: 'Trucks & Things That Go',
      notes: 'Caldecott Medal Winner — booming steam train sounds for vehicle lovers.',
      isbn: '9781416994152',
    },
    {
      title: 'Creepy Carrots!',
      author: 'Aaron Reynolds',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott Winner',
      theme: 'Funny & Silly',
      notes: 'Caldecott Honor — funny, playful Twilight-Zone twist with carrots!',
      isbn: '9781442402973',
    },
    {
      title: 'Interrupting Chicken',
      author: 'David Ezra Stein',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott Winner',
      theme: 'Bedtime & Cozy',
      notes: 'Caldecott Honor — little red chicken cannot stop interrupting Papa’s bedtime stories!',
      isbn: '9780763641689',
    },

    // =========================================================================
    // 5. EXACT MATCHES TO YOUR 4-YEAR-OLD'S 7 FAVORITES
    // =========================================================================
    {
      title: 'Secret Pizza Party',
      author: 'Adam Rubin',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Funny & Silly',
      notes: 'Same author as Dragons Love Tacos — raccoon plans a top-secret pizza heist!',
      isbn: '9780803739475',
    },
    {
      title: 'High Five',
      author: 'Adam Rubin',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Funny & Silly',
      notes: 'Same author as Dragons Love Tacos — interactive high-five tournament!',
      isbn: '9780525514596',
    },
    {
      title: 'Grumpy Monkey Party Time!',
      author: 'Suzanne Lang',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Feelings & Kindness',
      notes: 'Same author as Grumpy Monkey — Jim Panzee tries to survive a jungle party.',
      isbn: '9780593123997',
    },
    {
      title: 'Mighty, Mighty Construction Site',
      author: 'Sherri Duskey Rinker',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Trucks & Things That Go',
      notes: 'Daytime sequel to Goodnight, Goodnight, Construction Site — teamwork & big trucks!',
      isbn: '9781452152165',
    },
    {
      title: 'Little Blue Truck Leads the Way',
      author: 'Alice Schertle',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Trucks & Things That Go',
      notes: 'Blue visits the busy city — same catchy rhymes as Little Blue Truck.',
      isbn: '9780152063894',
    },
    {
      title: 'How to Catch a Dragon',
      author: 'Adam Wallace',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Funny & Silly',
      notes: 'Combines the How to Catch series with dragons & Lunar New Year!',
      isbn: '9781492680550',
    },
    {
      title: 'Ninja Red Riding Hood',
      author: 'Corey Rosen Schwartz',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Funny & Silly',
      notes: 'Martial arts fairy-tale comedy — awesome match for I Am a Highly Dangerous Warrior!',
      isbn: '9780399163548',
    },
    {
      title: 'Narwhal: Unicorn of the Sea',
      author: 'Ben Clanton',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Early Graphic Novels',
      notes: 'Perfect age 4–5 stepping-stone graphic novel alongside Dog Man — waffles & silly friends!',
      isbn: '9781101918265',
    },
    {
      title: 'Cat Kid Comic Club',
      author: 'Dav Pilkey',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Early Graphic Novels',
      notes: 'Same creator as Dog Man — silly baby frogs making comics together.',
      isbn: '9781338712766',
    },
    {
      title: 'InvestiGators',
      author: 'John Patrick Green',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Early Graphic Novels',
      notes: 'NYT Bestselling alligator spy comic — #1 recommendation for Dog Man fans!',
      isbn: '9781250219954',
    },
    {
      title: 'The Gruffalo',
      author: 'Julia Donaldson',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Matches Your Favorites',
      theme: 'Animals & Dinos',
      notes: 'Clever mouse outsmarts forest predators with unforgettable rhymes.',
      isbn: '9780142403877',
    },
    {
      title: "Don't Let the Pigeon Drive the Bus!",
      author: 'Mo Willems',
      reader: '4-Year-Old',
      status: 'to_borrow',
      source: 'Caldecott Winner',
      theme: 'Funny & Silly',
      notes: 'Caldecott Honor — interactive read-aloud where your 4-year-old gets to yell NO!',
      isbn: '9780786819881',
    },
  ];

  const verifiedPublisherIsbns = {
    'I Am a Highly Dangerous Warrior!': '9780316453974',
    'Grumpy Monkey': '9780553537864',
    'Broken': '9781774882009',
    'The Bakery Dragon': '9780593710999',
    'If You Make a Call on a Banana Phone': '9780063375222',
    'Knight Owl and Early Bird': '9780316564526',
    'Fireworks': '9780063216723',
    'Island Storm': '9780823456475',
    'Noodles on a Bicycle': '9780593706084',
  };

  return raw.map((item, idx) => {
    const pubIsbn = verifiedPublisherIsbns[item.title] || item.isbn;
    const coverUrl =
      pubIsbn && pubIsbn.length === 13
        ? `https://images.booksense.com/images/${pubIsbn.slice(-3)}/${pubIsbn.slice(-6, -3)}/${pubIsbn}.jpg`
        : item.isbn
          ? `https://covers.openlibrary.org/b/isbn/${item.isbn}-M.jpg?default=false`
          : '';

    return {
      id: `log_curated_${idx + 1}`,
      date: today,
      title: item.title,
      author: item.author,
      reader: item.reader,
      status: item.status,
      source: item.source,
      theme: item.theme,
      notes: item.notes,
      coverUrl,
      catalogUrl: smplSearchUrl(item.title, item.author),
      bibId: '',
      smplAvailability: null,
    };
  });
}

/**
 * Lookup map of known curated kids books -> verified cover URLs & authors (without pre-stuffing Book Pile).
 */
export function buildKnownCuratedCatalog() {
  return buildAllCuratedItems();
}

/**
 * Starter Book Log: ONLY seeds initial read/loved favorites for Milestones & "Picked for Liam".
 * Book Pile (status === 'to_borrow') starts completely empty until the family adds books from Discover!
 */
export function buildStarterBookLog() {
  return buildAllCuratedItems().filter((b) => b.status === 'loved' || b.status === 'liked');
}

