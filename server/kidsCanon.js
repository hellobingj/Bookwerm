/**
 * Bookwerm Kids Canon (2014–2026 Decade Bestsellers, Perennial Hall-of-Fame Read-Alouds & Beloved Kids Series).
 *
 * Why this exists:
 * - Retail sites (Amazon, Barnes & Noble, Goodreads) block automated server scraping with anti-bot WAFs/CAPTCHAs,
 *   and Goodreads retired its public API in Dec 2020.
 * - Library keyword searches alone miss iconic bestsellers whose MARC subject headings lack literal words like "funny".
 * - This curated taste-tagged canon captures 135+ of the highest-rated, top-selling children's picture books and
 *   stepping-stone series of the past decade+ (NYT #1 Bestsellers, Goodreads 4.2+★ crowd favorites, B&N Storytime
 *   Winners, Caldecott/Geisel honorees), which `discoveryEngine.js` batch-verifies LIVE against San Mateo Public
 *   Library (`S76C...` BibIDs + `7S` Main Library shelf status) in parallel Boolean queries!
 */

export const VIBE_LABELS = {
  silly_humor: 'Laugh-Out-Loud Humor',
  dragon_warrior_monster: 'Dragons, Knights & Monsters',
  trucks_things_that_go: 'Trucks, Trains & Things That Go',
  dinos_animals: 'Dinosaurs & Expressive Critters',
  early_graphic_novel: 'Early Graphic Novel Series',
  big_feelings: 'Big Feelings & Heart',
  bedtime_rhyme: 'Cozy Bedtime & Rhyme',
  quest_catch: 'Playful Quests & Traps',
};

/**
 * Infers a weighted taste profile (`Map<vibe, weight>`) from a child's Loved ❤️ and Liked 👍 books
 * (and gently dampens vibes if only Disliked 👎).
 */
export function buildChildTasteProfile(favorites = [], logEntries = []) {
  const weights = new Map([
    ['silly_humor', 1.4],
    ['dinos_animals', 1.1],
    ['dragon_warrior_monster', 1.0],
    ['trucks_things_that_go', 1.0],
    ['big_feelings', 1.0],
    ['early_graphic_novel', 0.9],
    ['bedtime_rhyme', 0.9],
    ['quest_catch', 0.9],
  ]);

  const seedReasonsByVibe = new Map();

  const bump = (vibe, delta, favTitle) => {
    weights.set(vibe, Math.max(0.2, (weights.get(vibe) || 1.0) + delta));
    if (delta > 0 && favTitle) {
      const list = seedReasonsByVibe.get(vibe) || [];
      if (!list.includes(favTitle)) list.push(favTitle);
      seedReasonsByVibe.set(vibe, list);
    }
  };

  const sourceItems = favorites.length > 0 ? favorites : logEntries.filter((e) => e.status === 'loved' || e.status === 'liked');

  for (const fav of sourceItems) {
    const mult = fav.status === 'loved' ? 1.8 : 1.15;
    const hay = `${fav.title || ''} ${fav.theme || ''} ${fav.notes || ''} ${fav.author || ''}`.toLowerCase();

    if (/taco|funny|silly|humor|warrior|pigeon|crayon|bad seed|underpants|pizza|laugh/.test(hay)) {
      bump('silly_humor', 1.2 * mult, fav.title);
    }
    if (/dragon|warrior|knight|monster|goblin|gruffalo|witch|wild thing|sword|ninja/.test(hay)) {
      bump('dragon_warrior_monster', 1.35 * mult, fav.title);
    }
    if (/truck|construction|train|excavator|bulldozer|tractor|car|vehicle|things that go|digger/.test(hay)) {
      bump('trucks_things_that_go', 1.35 * mult, fav.title);
    }
    if (/dinosaur|dino|rex|monkey|dog|cat|bear|animal|duck|elephant|pig|owl|shark|narwhal/.test(hay)) {
      bump('dinos_animals', 1.15 * mult, fav.title);
    }
    if (/dog man|pilkey|cat kid|graphic|comic|narwhal|investigator|pizza and taco|ladybug/.test(hay)) {
      bump('early_graphic_novel', 1.5 * mult, fav.title);
    }
    if (/grumpy|feeling|kindness|mood|emotion|angry|mad|worry|shy|heart|rabbit/.test(hay)) {
      bump('big_feelings', 1.25 * mult, fav.title);
    }
    if (/goodnight|good night|bedtime|sleep|dream|cozy|little blue truck|rhyme/.test(hay)) {
      bump('bedtime_rhyme', 1.15 * mult, fav.title);
    }
    if (/how to catch|catch a|trap|quest|adventure|hole|treasure|mystery/.test(hay)) {
      bump('quest_catch', 1.25 * mult, fav.title);
    }
  }

  return { weights, seedReasonsByVibe };
}

export const KIDS_DECADE_CANON = [
  // ===========================================================================
  // 1. SIBLING HITS & SEQUELS FROM BELOVED FAVORITE AUTHORS
  // ===========================================================================
  {
    title: 'Secret Pizza Party',
    author: 'Adam Rubin',
    isbn: '9780803739475',
    vibes: ['silly_humor', 'dinos_animals', 'quest_catch'],
    accolade: 'NYT Bestseller · By Dragons Love Tacos Team',
  },
  {
    title: 'Dragons Love Tacos 2: The Sequel',
    author: 'Adam Rubin',
    isbn: '9780525428886',
    series: 'Dragons Love Tacos',
    isSequel: true,
    vibes: ['silly_humor', 'dragon_warrior_monster'],
    accolade: '#1 NYT Bestseller Sequel',
  },
  {
    title: 'High Five',
    author: 'Adam Rubin',
    isbn: '9780525516460',
    vibes: ['silly_humor', 'quest_catch'],
    accolade: 'Interactive Hit · By Dragons Love Tacos Team',
  },
  {
    title: 'Robo-Sauce',
    author: 'Adam Rubin',
    isbn: '9780525428879',
    vibes: ['silly_humor', 'dragon_warrior_monster'],
    accolade: 'NYT Bestseller · Giant Robot Comedy',
  },
  {
    title: 'Gladys the Magic Chicken',
    author: 'Adam Rubin',
    isbn: '9780525515982',
    vibes: ['silly_humor', 'quest_catch', 'dinos_animals'],
    accolade: 'Epic Silly Quest · By Adam Rubin',
  },
  {
    title: 'Cat Kid Comic Club',
    author: 'Dav Pilkey',
    isbn: '9781338712766',
    series: 'Cat Kid Comic Club',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'silly_humor', 'dinos_animals'],
    accolade: '#1 Bestselling Series · By Dog Man Creator',
  },
  {
    title: 'A Friend for Dragon',
    author: 'Dav Pilkey',
    isbn: '9781338341058',
    series: 'Dragon Tales',
    vibes: ['dragon_warrior_monster', 'silly_humor', 'early_graphic_novel'],
    accolade: 'Beloved Early Series · By Dav Pilkey',
  },
  {
    title: 'The Hallo-Wiener',
    author: 'Dav Pilkey',
    isbn: '9780439079464',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: 'Classic Funny Picture Book · By Dav Pilkey',
  },
  {
    title: 'Dog Breath: The Horrible Trouble with Hally Tosis',
    author: 'Dav Pilkey',
    isbn: '9780590474665',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: 'Laugh-Out-Loud Classic · By Dav Pilkey',
  },
  {
    title: 'Dog Man: Unleashed',
    author: 'Dav Pilkey',
    isbn: '9780545935203',
    series: 'Dog Man',
    format: 'Graphic Novel',
    isSequel: true,
    vibes: ['early_graphic_novel', 'silly_humor'],
    accolade: 'Dog Man #2 · #1 Bestseller',
  },
  {
    title: 'Steam Train, Dream Train',
    author: 'Sherri Duskey Rinker',
    isbn: '9781452109206',
    vibes: ['trucks_things_that_go', 'bedtime_rhyme', 'dinos_animals'],
    accolade: '#1 NYT Bestseller · By Construction Site Author',
  },
  {
    title: 'Mighty, Mighty Construction Site',
    author: 'Sherri Duskey Rinker',
    isbn: '9781452152165',
    series: 'Construction Site',
    isSequel: true,
    vibes: ['trucks_things_that_go', 'bedtime_rhyme'],
    accolade: '#1 NYT Bestseller · Construction Site Series',
  },
  {
    title: 'Three Cheers for Kid McGear!',
    author: 'Sherri Duskey Rinker',
    isbn: '9781452155821',
    series: 'Construction Site',
    isSequel: true,
    vibes: ['trucks_things_that_go', 'big_feelings'],
    accolade: 'NYT Bestseller · Construction Site Series',
  },
  {
    title: 'Roto and Roy: Helicopter Heroes',
    author: 'Sherri Duskey Rinker',
    isbn: '9780316422888',
    series: 'Roto and Roy',
    vibes: ['trucks_things_that_go', 'quest_catch'],
    accolade: 'Rescue Adventure · By Construction Site Author',
  },
  {
    title: 'Little Blue Truck Leads the Way',
    author: 'Alice Schertle',
    isbn: '9780547575742',
    series: 'Little Blue Truck',
    isSequel: true,
    vibes: ['trucks_things_that_go', 'bedtime_rhyme'],
    accolade: 'NYT Bestseller · Little Blue Truck Series',
  },
  {
    title: 'Good Night, Little Blue Truck',
    author: 'Alice Schertle',
    isbn: '9781328884251',
    series: 'Little Blue Truck',
    isSequel: true,
    vibes: ['trucks_things_that_go', 'bedtime_rhyme'],
    accolade: '#1 Bedtime Bestseller · Little Blue Truck',
  },
  {
    title: 'Grumpy Monkey Party Time!',
    author: 'Suzanne Lang',
    isbn: '9780593121405',
    series: 'Grumpy Monkey',
    isSequel: true,
    vibes: ['big_feelings', 'silly_humor', 'dinos_animals'],
    accolade: 'NYT Bestseller · Grumpy Monkey Series',
  },
  {
    title: 'How to Catch a Dragon',
    author: 'Adam Wallace',
    isbn: '9781492693994',
    series: 'How to Catch',
    isSequel: true,
    vibes: ['quest_catch', 'dragon_warrior_monster'],
    accolade: 'NYT Bestseller · How to Catch Series',
  },
  {
    title: 'How to Catch a Monster',
    author: 'Adam Wallace',
    isbn: '9781492646310',
    series: 'How to Catch',
    isSequel: true,
    vibes: ['quest_catch', 'dragon_warrior_monster', 'silly_humor'],
    accolade: 'NYT Bestseller · How to Catch Series',
  },

  // ===========================================================================
  // 2. MO WILLEMS HALL-OF-FAME SERIES (PIGEON, ELEPHANT & PIGGIE, KNUFFLE BUNNY)
  // ===========================================================================
  {
    title: "Don't Let the Pigeon Drive the Bus!",
    author: 'Mo Willems',
    isbn: '9780786819881',
    series: 'Pigeon',
    vibes: ['silly_humor', 'trucks_things_that_go', 'big_feelings'],
    accolade: 'Caldecott Honor · Iconic Pigeon Series #1',
  },
  {
    title: 'The Duckling Gets a Cookie!?',
    author: 'Mo Willems',
    isbn: '9781423151289',
    series: 'Pigeon',
    vibes: ['silly_humor', 'big_feelings', 'dinos_animals'],
    accolade: 'Pigeon Series Crowd Favorite',
  },
  {
    title: 'The Pigeon HAS to Go to School!',
    author: 'Mo Willems',
    isbn: '9781368046459',
    series: 'Pigeon',
    vibes: ['silly_humor', 'big_feelings', 'trucks_things_that_go'],
    accolade: '#1 NYT Bestseller · Pigeon Series',
  },
  {
    title: 'Today I Will Fly!',
    author: 'Mo Willems',
    isbn: '9781423102953',
    series: 'Elephant & Piggie',
    vibes: ['silly_humor', 'dinos_animals', 'early_graphic_novel'],
    accolade: 'Geisel Award · Elephant & Piggie #1',
  },
  {
    title: 'We Are in a Book!',
    author: 'Mo Willems',
    isbn: '9781423133087',
    series: 'Elephant & Piggie',
    vibes: ['silly_humor', 'dinos_animals', 'early_graphic_novel'],
    accolade: 'Geisel Honor · Elephant & Piggie Fan #1',
  },
  {
    title: 'Waiting Is Not Easy!',
    author: 'Mo Willems',
    isbn: '9781423199571',
    series: 'Elephant & Piggie',
    vibes: ['silly_humor', 'big_feelings', 'dinos_animals'],
    accolade: 'Geisel Honor · Elephant & Piggie',
  },
  {
    title: 'Knuffle Bunny: A Cautionary Tale',
    author: 'Mo Willems',
    isbn: '9780786818709',
    series: 'Knuffle Bunny',
    vibes: ['big_feelings', 'silly_humor'],
    accolade: 'Caldecott Honor · Knuffle Bunny Trilogy',
  },
  {
    title: 'Leonardo, the Terrible Monster',
    author: 'Mo Willems',
    isbn: '9780786852949',
    series: 'Leonardo & Sam',
    vibes: ['dragon_warrior_monster', 'silly_humor', 'big_feelings'],
    accolade: 'Mo Willems Monster Classic',
  },
  {
    title: 'Goldilocks and the Three Dinosaurs',
    author: 'Mo Willems',
    isbn: '9780062104182',
    vibes: ['dinos_animals', 'silly_humor', 'quest_catch'],
    accolade: 'NYT Bestseller · Hilarious Dino Twist',
  },
  {
    title: "Nanette's Baguette",
    author: 'Mo Willems',
    isbn: '9781484722862',
    vibes: ['silly_humor', 'bedtime_rhyme'],
    accolade: '#1 NYT Bestseller · Rhyming Giggles',
  },

  // ===========================================================================
  // 3. EARLY GRAPHIC NOVEL & STEPPING-STONE SERIES (FOR DOG MAN FANS!)
  // ===========================================================================
  {
    title: 'Narwhal: Unicorn of the Sea',
    author: 'Ben Clanton',
    isbn: '9781101918715',
    series: 'Narwhal and Jelly',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'silly_humor', 'dinos_animals'],
    accolade: 'NYT Bestselling Series · Narwhal & Jelly #1',
  },
  {
    title: 'InvestiGators',
    author: 'John Patrick Green',
    isbn: '9781250219954',
    series: 'InvestiGators',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'silly_humor', 'quest_catch', 'dinos_animals'],
    accolade: 'NYT Bestselling Comic Series · For Dog Man Fans',
  },
  {
    title: "Pizza and Taco: Who's the Best?",
    author: 'Stephen Shaskan',
    isbn: '9780593123300',
    series: 'Pizza and Taco',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'silly_humor'],
    accolade: 'Beloved Early Graphic Series · Pizza & Taco #1',
  },
  {
    title: 'Sir Ladybug',
    author: 'Corey R. Tabor',
    isbn: '9780063069060',
    series: 'Sir Ladybug',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'dragon_warrior_monster', 'silly_humor'],
    accolade: 'ALA Geisel Winner ·Gentle Knight Comic Series',
  },
  {
    title: 'Pea, Bee, & Jay: Stuck Together',
    author: 'Brian Smith',
    isbn: '9780062981172',
    series: 'Pea, Bee, & Jay',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'silly_humor', 'quest_catch'],
    accolade: 'SLJ Starred Early Graphic Series #1',
  },
  {
    title: 'Fox + Chick: The Party and Other Stories',
    author: 'Sergio Ruzzier',
    isbn: '9781452152882',
    series: 'Fox + Chick',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'silly_humor', 'dinos_animals'],
    accolade: 'Geisel Honor · Cozy Comic Series',
  },
  {
    title: 'Baloney and Friends',
    author: 'Greg Pizzoli',
    isbn: '9781368054546',
    series: 'Baloney and Friends',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'silly_humor', 'dinos_animals'],
    accolade: 'Kids Graphic Series · By Geisel Winner',
  },
  {
    title: 'CatStronauts: Mission Moon',
    author: 'Drew Brockington',
    isbn: '9780316307451',
    series: 'CatStronauts',
    format: 'Graphic Novel',
    vibes: ['early_graphic_novel', 'trucks_things_that_go', 'dinos_animals'],
    accolade: 'Space Adventure Graphic Series #1',
  },
  {
    title: 'Cornbread & Poppy',
    author: 'Matthew Cordell',
    isbn: '9780316530750',
    series: 'Cornbread & Poppy',
    vibes: ['quest_catch', 'dinos_animals', 'early_graphic_novel'],
    accolade: 'Illustrated Early Series · By Caldecott Winner',
  },
  {
    title: 'Mercy Watson to the Rescue',
    author: 'Kate DiCamillo',
    isbn: '9780763645045',
    series: 'Mercy Watson',
    vibes: ['silly_humor', 'dinos_animals', 'quest_catch'],
    accolade: 'NYT Bestselling Read-Aloud Chapter Series #1',
  },
  {
    title: 'Hi, Jack!',
    author: 'Mac Barnett',
    isbn: '9780593113691',
    series: 'Jack',
    vibes: ['silly_humor', 'dinos_animals', 'early_graphic_novel'],
    accolade: 'Mischievous Monkey Series · By Mac Barnett',
  },

  // ===========================================================================
  // 4. DRAGONS, WARRIORS, KNIGHTS, MONSTERS & ACTION (FOR DANGEROUS WARRIOR FANS)
  // ===========================================================================
  {
    title: 'Knight Owl',
    author: 'Christopher Denise',
    isbn: '9780316310628',
    series: 'Knight Owl',
    vibes: ['dragon_warrior_monster', 'silly_humor', 'dinos_animals'],
    accolade: 'Caldecott Honor & #1 NYT Bestseller',
  },
  {
    title: 'Knight Owl and Early Bird',
    author: 'Christopher Denise',
    isbn: '9780316570237',
    series: 'Knight Owl',
    isSequel: true,
    vibes: ['dragon_warrior_monster', 'silly_humor', 'dinos_animals'],
    accolade: 'NYT Bestseller · Knight Owl #2',
  },
  {
    title: 'The Bakery Dragon',
    author: 'Devin Elle Kurtz',
    isbn: '9780593697993',
    vibes: ['dragon_warrior_monster', 'silly_humor', 'big_feelings'],
    accolade: 'B&N Picture Book Winner & NYT Bestseller',
  },
  {
    title: 'Nobody Likes a Goblin',
    author: 'Ben Hatke',
    isbn: '9781626720817',
    vibes: ['dragon_warrior_monster', 'quest_catch', 'big_feelings'],
    accolade: 'Goodreads 4.3★ · Heroic Little Goblin Quest',
  },
  {
    title: "Julia's House for Lost Creatures",
    author: 'Ben Hatke',
    isbn: '9781596438668',
    series: "Julia's House",
    vibes: ['dragon_warrior_monster', 'silly_humor'],
    accolade: 'Magical Creatures Series #1',
  },
  {
    title: 'The Princess in Black',
    author: 'Shannon Hale',
    isbn: '9780763678883',
    series: 'The Princess in Black',
    vibes: ['dragon_warrior_monster', 'silly_humor', 'quest_catch'],
    accolade: 'NYT Bestselling Monster-Battling Series #1',
  },
  {
    title: 'The Gruffalo',
    author: 'Julia Donaldson',
    isbn: '9780142403877',
    series: 'Gruffalo',
    vibes: ['dragon_warrior_monster', 'bedtime_rhyme', 'dinos_animals', 'quest_catch'],
    accolade: '13M+ Copies Sold · Modern Monster Classic',
  },
  {
    title: 'Room on the Broom',
    author: 'Julia Donaldson',
    isbn: '9780142501122',
    vibes: ['dragon_warrior_monster', 'bedtime_rhyme', 'dinos_animals'],
    accolade: 'Goodreads 4.4★ · Witch, Dragon & Friends Classic',
  },
  {
    title: 'Zog',
    author: 'Julia Donaldson',
    isbn: '9780545417259',
    vibes: ['dragon_warrior_monster', 'silly_humor', 'bedtime_rhyme'],
    accolade: 'Beloved Dragon School Adventure',
  },
  {
    title: 'The Highway Rat',
    author: 'Julia Donaldson',
    isbn: '9780545655200',
    vibes: ['dragon_warrior_monster', 'silly_humor', 'bedtime_rhyme'],
    accolade: 'Swashbuckling Rhyming Adventure',
  },
  {
    title: 'The Wall in the Middle of the Book',
    author: 'Jon Agee',
    isbn: '9780525555452',
    vibes: ['dragon_warrior_monster', 'silly_humor'],
    accolade: 'NYT Best Illustrated · Silly Knight & Ogre',
  },
  {
    title: 'Creepy Carrots!',
    author: 'Aaron Reynolds',
    isbn: '9781442402973',
    series: 'Creepy Tales',
    vibes: ['silly_humor', 'dragon_warrior_monster', 'dinos_animals'],
    accolade: 'Caldecott Honor · Creepy Trilogy #1',
  },
  {
    title: 'Creepy Pair of Underwear!',
    author: 'Aaron Reynolds',
    isbn: '9781442402980',
    series: 'Creepy Tales',
    vibes: ['silly_humor', 'dragon_warrior_monster'],
    accolade: '#1 NYT Bestseller · Creepy Trilogy #2',
  },
  {
    title: 'Where the Wild Things Are',
    author: 'Maurice Sendak',
    isbn: '9780060254926',
    vibes: ['dragon_warrior_monster', 'big_feelings', 'quest_catch'],
    accolade: 'Caldecott Medal · All-Time #1 Picture Book',
  },
  {
    title: 'Gustavo, the Shy Ghost',
    author: 'Flavia Z. Drago',
    isbn: '9781536211146',
    series: 'World of Gustavo',
    vibes: ['dragon_warrior_monster', 'big_feelings'],
    accolade: '#1 NYT Bestseller · World of Gustavo Series',
  },
  {
    title: 'The Barnabus Project',
    author: 'Terry Fan',
    isbn: '9780735263260',
    vibes: ['dragon_warrior_monster', 'quest_catch', 'dinos_animals'],
    accolade: 'Governor General Winner · Epic Escape Quest',
  },
  {
    title: "There's a Dragon in Your Book",
    author: 'Tom Fletcher',
    isbn: '9780525646495',
    series: "Who's in Your Book",
    vibes: ['dragon_warrior_monster', 'silly_humor', 'quest_catch'],
    accolade: 'Interactive Hit · Who’s in Your Book Series',
  },
  {
    title: 'Not Quite Narwhal',
    author: 'Jessie Sima',
    isbn: '9781481469098',
    vibes: ['dragon_warrior_monster', 'dinos_animals', 'big_feelings'],
    accolade: 'NYT Bestseller · Unicorn & Narwhal Favorite',
  },

  // ===========================================================================
  // 5. DECADE BLOCKBUSTER COMEDIES & TOP-SELLING SERIES (2014–2026)
  // ===========================================================================
  {
    title: 'The Day the Crayons Quit',
    author: 'Drew Daywalt',
    isbn: '9780399255373',
    series: 'The Crayons',
    vibes: ['silly_humor', 'big_feelings'],
    accolade: '#1 NYT Decade Mega-Bestseller (500+ Weeks!)',
  },
  {
    title: 'The Day the Crayons Came Home',
    author: 'Drew Daywalt',
    isbn: '9780399172755',
    series: 'The Crayons',
    isSequel: true,
    vibes: ['silly_humor', 'quest_catch'],
    accolade: '#1 NYT Bestseller · Crayons Series',
  },
  {
    title: 'The Legend of Rock Paper Scissors',
    author: 'Drew Daywalt',
    isbn: '9780062438898',
    vibes: ['silly_humor', 'dragon_warrior_monster'],
    accolade: 'NYT Bestseller & Goodreads Choice Winner · Warrior Comedy!',
  },
  {
    title: 'The Book with No Pictures',
    author: 'B. J. Novak',
    isbn: '9780803741713',
    vibes: ['silly_humor'],
    accolade: '#1 NYT Decade Bestseller · Guaranteed Kid Roars',
  },
  {
    title: "We Don't Eat Our Classmates",
    author: 'Ryan T. Higgins',
    isbn: '9781368003551',
    series: 'Penelope Rex',
    vibes: ['silly_humor', 'dinos_animals', 'big_feelings'],
    accolade: '#1 NYT Bestseller · Penelope Rex Series #1',
  },
  {
    title: 'Mother Bruce',
    author: 'Ryan T. Higgins',
    isbn: '9781484730881',
    series: 'Mother Bruce',
    vibes: ['silly_humor', 'big_feelings', 'dinos_animals'],
    accolade: 'E.B. White Read-Aloud Winner · Grumpy Bear Series #1',
  },
  {
    title: 'The Bad Seed',
    author: 'Jory John',
    isbn: '9780062467768',
    series: 'The Food Group',
    vibes: ['big_feelings', 'silly_humor'],
    accolade: '#1 NYT Bestseller · Food Group Series #1',
  },
  {
    title: 'The Good Egg',
    author: 'Jory John',
    isbn: '9780062866004',
    series: 'The Food Group',
    vibes: ['big_feelings', 'silly_humor'],
    accolade: '#1 NYT Bestseller · Food Group Series',
  },
  {
    title: 'The Cool Bean',
    author: 'Jory John',
    isbn: '9780062954527',
    series: 'The Food Group',
    vibes: ['big_feelings', 'silly_humor'],
    accolade: '#1 NYT Bestseller · Food Group Series',
  },
  {
    title: 'The Couch Potato',
    author: 'Jory John',
    isbn: '9780062954534',
    series: 'The Food Group',
    vibes: ['silly_humor', 'big_feelings'],
    accolade: '#1 NYT Bestseller · Food Group Series',
  },
  {
    title: 'Goodnight Already!',
    author: 'Jory John',
    isbn: '9780062286208',
    series: 'Bear and Duck',
    vibes: ['silly_humor', 'bedtime_rhyme', 'big_feelings', 'dinos_animals'],
    accolade: 'Hilarious Grumpy Bear Series · Bear & Duck #1',
  },
  {
    title: 'I Want My Hat Back',
    author: 'Jon Klassen',
    isbn: '9780763655983',
    series: 'Hat Trilogy',
    vibes: ['silly_humor', 'dinos_animals', 'quest_catch'],
    accolade: '#1 NYT Bestseller · Deadpan Hat Trilogy #1',
  },
  {
    title: 'This Is Not My Hat',
    author: 'Jon Klassen',
    isbn: '9780763655990',
    series: 'Hat Trilogy',
    vibes: ['silly_humor', 'dinos_animals', 'quest_catch'],
    accolade: 'Caldecott Medal Winner · Hat Trilogy #2',
  },
  {
    title: 'The Rock from the Sky',
    author: 'Jon Klassen',
    isbn: '9781536215625',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: 'NYT Best Children’s Book · Deadpan Comedy',
  },
  {
    title: 'Sam and Dave Dig a Hole',
    author: 'Mac Barnett',
    isbn: '9780763662295',
    vibes: ['quest_catch', 'silly_humor', 'trucks_things_that_go'],
    accolade: 'Caldecott Honor · Treasure-Digging Classic',
  },
  {
    title: 'Triangle',
    author: 'Mac Barnett',
    isbn: '9780763696030',
    series: 'Shape Trilogy',
    vibes: ['silly_humor', 'quest_catch'],
    accolade: 'NYT Bestseller · Mac Barnett & Jon Klassen Trilogy',
  },
  {
    title: 'Extra Yarn',
    author: 'Mac Barnett',
    isbn: '9780061953385',
    vibes: ['big_feelings', 'quest_catch'],
    accolade: 'Caldecott Honor · Modern Classic',
  },
  {
    title: 'Lady Pancake & Sir French Toast',
    author: 'Josh Funk',
    isbn: '9781454914464',
    series: 'Lady Pancake & Sir French Toast',
    vibes: ['silly_humor', 'quest_catch', 'bedtime_rhyme'],
    accolade: 'Beloved 5-Book Fridge Race Series #1',
  },
  {
    title: 'Interrupting Chicken',
    author: 'David Ezra Stein',
    isbn: '9780763641689',
    series: 'Interrupting Chicken',
    vibes: ['silly_humor', 'bedtime_rhyme', 'dinos_animals'],
    accolade: 'Caldecott Honor · Bedtime Comedy Series #1',
  },
  {
    title: 'Stuck',
    author: 'Oliver Jeffers',
    isbn: '9780399257377',
    vibes: ['silly_humor', 'trucks_things_that_go'],
    accolade: 'NYT Best Illustrated · Absurd Escalating Comedy',
  },
  {
    title: "There's a Ghost in This House",
    author: 'Oliver Jeffers',
    isbn: '9780593462232',
    vibes: ['quest_catch', 'dragon_warrior_monster', 'silly_humor'],
    accolade: 'B&N Picture Book Winner · See-Through Pages!',
  },
  {
    title: "Don't Push the Button!",
    author: 'Bill Cotter',
    isbn: '9781402287466',
    series: "Don't Push the Button",
    vibes: ['silly_humor', 'dragon_warrior_monster', 'quest_catch'],
    accolade: 'USA Today Bestselling Monster Series #1',
  },
  {
    title: 'Press Here',
    author: 'Hervé Tullet',
    isbn: '9780811879545',
    vibes: ['quest_catch', 'silly_humor'],
    accolade: '4-Year NYT Bestseller · Interactive Magic',
  },
  {
    title: 'Click, Clack, Moo: Cows That Type',
    author: 'Doreen Cronin',
    isbn: '9780689832130',
    series: 'Click Clack',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: 'Caldecott Honor · Hilarious Farm Strike Series #1',
  },
  {
    title: 'Escargot',
    author: 'Dashka Slater',
    isbn: '9780374302818',
    series: 'Escargot',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: 'B&N Storytime Award · Charming French Snail Series',
  },
  {
    title: 'Mr. S',
    author: 'Monica Arnaldo',
    isbn: '9780063003958',
    vibes: ['silly_humor'],
    accolade: 'B&N Best Kids Pick · Sandwich Teacher Mystery!',
  },
  {
    title: "Don't Trust Fish",
    author: 'Neil Sharpson',
    isbn: '9780593699393',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: 'Indie #1 Bestseller · Outrageously Funny',
  },
  {
    title: 'Bathe the Cat',
    author: 'Alice B. McGinty',
    isbn: '9781452142708',
    vibes: ['silly_humor', 'dinos_animals', 'bedtime_rhyme'],
    accolade: 'ALA Notable · Mixed-Up Chores Chaos',
  },
  {
    title: 'Mel Fell',
    author: 'Corey R. Tabor',
    isbn: '9780062878014',
    vibes: ['dinos_animals', 'quest_catch', 'big_feelings'],
    accolade: 'Caldecott Honor · Flip-the-Book Vertical Adventure',
  },
  {
    title: 'Ursula Upside Down',
    author: 'Corey R. Tabor',
    isbn: '9780063275560',
    vibes: ['dinos_animals', 'big_feelings', 'silly_humor'],
    accolade: 'B&N & SLJ Best Picture Book',
  },
  {
    title: 'The Adventures of Beekle: The Unimaginary Friend',
    author: 'Dan Santat',
    isbn: '9780316199988',
    vibes: ['quest_catch', 'big_feelings', 'dragon_warrior_monster'],
    accolade: 'Caldecott Medal Winner',
  },
  {
    title: 'After the Fall (How Humpty Dumpty Got Back Up Again)',
    author: 'Dan Santat',
    isbn: '9781626726826',
    vibes: ['big_feelings', 'quest_catch'],
    accolade: 'NYT Best Children’s Book · Unforgettable Twist Ending',
  },
  {
    title: 'Shh! We Have a Plan',
    author: 'Chris Haughton',
    isbn: '9780763672935',
    vibes: ['silly_humor', 'quest_catch', 'dinos_animals'],
    accolade: 'Ezra Jack Keats Honor · Slapstick Trap Comedy!',
  },
  {
    title: 'Oh No, George!',
    author: 'Chris Haughton',
    isbn: '9780763655464',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: ' Goodreads 4.2★ · Dog Trying So Hard to Be Good',
  },
  {
    title: 'If You Make a Call on a Banana Phone',
    author: 'Gideon Sterer',
    isbn: '9780316565400',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: 'B&N Picture Book Finalist',
  },
  {
    title: 'Broken',
    author: 'X. Fang',
    isbn: '9781774885024',
    vibes: ['big_feelings', 'silly_humor'],
    accolade: 'NYT Best Illustrated · Relatable Kid Comedy',
  },

  // ===========================================================================
  // 6. TRUCKS, DIGGERS, TRAINS & THINGS THAT GO (FOR LITTLE BLUE TRUCK & CONSTRUCTION FANS)
  // ===========================================================================
  {
    title: 'I Stink!',
    author: 'Kate McMullan',
    isbn: '9780060291372',
    series: ' McMullan Vehicles',
    vibes: ['trucks_things_that_go', 'silly_humor'],
    accolade: 'NYT Best Illustrated · Roaring Garbage Truck Classic!',
  },
  {
    title: "I'm Dirty!",
    author: 'Kate McMullan',
    isbn: '9780060092931',
    series: 'McMullan Vehicles',
    vibes: ['trucks_things_that_go', 'silly_humor'],
    accolade: 'Action-Packed Backhoe Loader Hit!',
  },
  {
    title: "I'm Brave!",
    author: 'Kate McMullan',
    isbn: '9780062119261',
    series: 'McMullan Vehicles',
    vibes: ['trucks_things_that_go', 'dragon_warrior_monster'],
    accolade: 'Heroic Fire Engine Read-Aloud',
  },
  {
    title: 'Otis',
    author: 'Loren Long',
    isbn: '9780399252488',
    series: 'Otis the Tractor',
    vibes: ['trucks_things_that_go', 'dinos_animals', 'big_feelings'],
    accolade: '#1 NYT Bestselling Tractor Series #1',
  },
  {
    title: "Bulldozer's Big Day",
    author: 'Candace Fleming',
    isbn: '9781442493865',
    series: 'Bulldozer',
    vibes: ['trucks_things_that_go', 'big_feelings'],
    accolade: 'ALA Notable · Sweet Construction Birthday Story',
  },
  {
    title: 'Trashy Town',
    author: 'Andrea Zimmerman',
    isbn: '9780060271398',
    vibes: ['trucks_things_that_go', 'bedtime_rhyme'],
    accolade: 'Beloved Dump-It-In Garbage Truck Chant',
  },
  {
    title: 'If I Built a Car',
    author: 'Chris Van Dusen',
    isbn: '9780803729988',
    series: 'If I Built',
    vibes: ['trucks_things_that_go', 'bedtime_rhyme', 'quest_catch'],
    accolade: 'E.B. White Winner · Wild Invention Rhymes #1',
  },
  {
    title: 'If I Built a House',
    author: 'Chris Van Dusen',
    isbn: '9780803737518',
    series: 'If I Built',
    vibes: ['trucks_things_that_go', 'bedtime_rhyme', 'quest_catch'],
    accolade: 'Goodreads 4.4★ · Racetrack & Slide Dream House!',
  },
  {
    title: 'Cars and Trucks and Things That Go',
    author: 'Richard Scarry',
    isbn: '9780307157850',
    vibes: ['trucks_things_that_go', 'silly_humor', 'quest_catch'],
    accolade: 'All-Time Top Seller · Find Goldbug on Every Page!',
  },
  {
    title: 'Little Excavator',
    author: 'Anna Dewdney',
    isbn: '9781101999202',
    vibes: ['trucks_things_that_go', 'bedtime_rhyme', 'big_feelings'],
    accolade: '#1 NYT Bestseller · Plucky Little Digger',
  },
  {
    title: 'Where Do Diggers Sleep at Night?',
    author: 'Brianna Caplan Sayres',
    isbn: '9780375866944',
    series: 'Where Do Diggers',
    vibes: ['trucks_things_that_go', 'bedtime_rhyme'],
    accolade: 'Bedtime Truck Favorite Series #1',
  },
  {
    title: 'Locomotive',
    author: 'Brian Floca',
    isbn: '9781416994152',
    vibes: ['trucks_things_that_go'],
    accolade: 'Caldecott Medal Winner · Epic Steam Train Journey',
  },
  {
    title: 'My Papi Has a Motorcycle',
    author: 'Isabel Quintero',
    isbn: '9780525553410',
    vibes: ['trucks_things_that_go', 'big_feelings'],
    accolade: 'Pura Belpré Honor & NYT Best Kids',
  },

  // ===========================================================================
  // 7. DINOSAURS & EXPRESSIVE ANIMALS (FOR HOW TO CATCH A DINO & GRUMPY MONKEY FANS)
  // ===========================================================================
  {
    title: 'Tiny T. Rex and the Impossible Hug',
    author: 'Jonathan Stutzman',
    isbn: '9781452170336',
    series: 'Tiny T. Rex',
    vibes: ['dinos_animals', 'big_feelings', 'silly_humor'],
    accolade: 'Indie #1 Bestseller · Tiny T. Rex Series #1',
  },
  {
    title: 'Dinosaur vs. Bedtime',
    author: 'Bob Shea',
    isbn: '9781423113355',
    series: 'Dinosaur vs.',
    vibes: ['dinos_animals', 'dragon_warrior_monster', 'bedtime_rhyme', 'silly_humor'],
    accolade: 'Roaring High-Energy Series · Dinosaur vs. #1',
  },
  {
    title: "Unicorn Thinks He's Pretty Great",
    author: 'Bob Shea',
    isbn: '9781423159520',
    vibes: ['silly_humor', 'dinos_animals', 'big_feelings'],
    accolade: 'Laugh-Out-Loud Jealous Goat vs. Unicorn!',
  },
  {
    title: 'Gigantosaurus',
    author: 'Jonny Duddle',
    isbn: '9780763674618',
    vibes: ['dinos_animals', 'quest_catch', 'silly_humor'],
    accolade: 'Hit Dino Adventure (Inspired the TV Series!)',
  },
  {
    title: 'How Do Dinosaurs Say Good Night?',
    author: 'Jane Yolen',
    isbn: '9780590316811',
    series: 'How Do Dinosaurs',
    vibes: ['dinos_animals', 'bedtime_rhyme', 'silly_humor'],
    accolade: '15M+ Series Bestseller · Silly Bedtime Dinos #1',
  },
  {
    title: 'Pete the Cat: I Love My White Shoes',
    author: 'Eric Litwin',
    isbn: '9780061906220',
    series: 'Pete the Cat',
    vibes: ['dinos_animals', 'big_feelings', 'silly_humor', 'bedtime_rhyme'],
    accolade: '#1 NYT Bestselling Series · Cool No-Worry Cat!',
  },
  {
    title: 'Pete the Cat and His Four Groovy Buttons',
    author: 'Eric Litwin',
    isbn: '9780062110589',
    series: 'Pete the Cat',
    vibes: ['dinos_animals', 'silly_humor', 'bedtime_rhyme'],
    accolade: 'Geisel Honor · Pete the Cat Fan Favorite',
  },
  {
    title: 'Bear Snores On',
    author: 'Karma Wilson',
    isbn: '9780689831874',
    series: 'Bear and Friends',
    vibes: ['dinos_animals', 'bedtime_rhyme'],
    accolade: 'NYT Bestselling Cozy Bear Series #1',
  },
  {
    title: "Giraffes Can't Dance",
    author: 'Giles Andreae',
    isbn: '9780439287197',
    vibes: ['dinos_animals', 'big_feelings', 'bedtime_rhyme'],
    accolade: '#1 Decade Bestseller · Confidence & Rhythm',
  },
  {
    title: 'The Koala Who Could',
    author: 'Rachel Bright',
    isbn: '9780545914260',
    series: 'Rachel Bright Animal Tales',
    vibes: ['dinos_animals', 'big_feelings', 'bedtime_rhyme'],
    accolade: 'Goodreads 4.4★ · Trying New Things Hit!',
  },
  {
    title: 'The Lion Inside',
    author: 'Rachel Bright',
    isbn: '9780545938365',
    series: 'Rachel Bright Animal Tales',
    vibes: ['dinos_animals', 'big_feelings', 'dragon_warrior_monster'],
    accolade: 'International Bestseller · Tiny Mouse Finds His Roar',
  },
  {
    title: 'The Squirrels Who Squabbled',
    author: 'Rachel Bright',
    isbn: '9781338162967',
    series: 'Rachel Bright Animal Tales',
    vibes: ['dinos_animals', 'silly_humor', 'quest_catch'],
    accolade: 'Hilarious Pinecone Chase in Rhyme',
  },
  {
    title: 'The Wonky Donkey',
    author: 'Craig Smith',
    isbn: '9780545261241',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: '#1 Global Viral Read-Aloud Tongue-Twister',
  },
  {
    title: 'The Pout-Pout Fish',
    author: 'Deborah Diesen',
    isbn: '9780374360962',
    series: 'Pout-Pout Fish',
    vibes: ['big_feelings', 'dinos_animals', 'bedtime_rhyme'],
    accolade: 'NYT Decade Bestseller · Grumpy Sea Cousin to Grumpy Monkey!',
  },
  {
    title: 'Llama Llama Mad at Mama',
    author: 'Anna Dewdney',
    isbn: '9780670062409',
    series: 'Llama Llama',
    vibes: ['big_feelings', 'dinos_animals', 'bedtime_rhyme'],
    accolade: 'Beloved Big-Feelings Series · Llama Llama',
  },
  {
    title: 'Strictly No Elephants',
    author: 'Lisa Mantchev',
    isbn: '9781481416474',
    vibes: ['dinos_animals', 'big_feelings'],
    accolade: 'NYT Bestseller · Kindness & Friendship Gem',
  },
  {
    title: 'They All Saw a Cat',
    author: 'Brendan Wenzel',
    isbn: '9781452150130',
    vibes: ['dinos_animals'],
    accolade: 'Caldecott Honor & NYT Bestseller',
  },
  {
    title: 'Hot Dog',
    author: 'Doug Salati',
    isbn: '9780593308431',
    vibes: ['dinos_animals', 'big_feelings'],
    accolade: '2023 Caldecott Medal Winner',
  },
  {
    title: 'Bark, George',
    author: 'Jules Feiffer',
    isbn: '9780062051851',
    vibes: ['silly_humor', 'dinos_animals'],
    accolade: 'ALA Notable ·Unbeatable Twist-Ending Puppy Comedy!',
  },
  {
    title: 'A Sick Day for Amos McGee',
    author: 'Philip C. Stead',
    isbn: '9781596434028',
    vibes: ['dinos_animals', 'big_feelings', 'bedtime_rhyme'],
    accolade: 'Caldecott Medal Winner · Gentle Zoo Classic',
  },

  // ===========================================================================
  // 8. BIG FEELINGS, CURIOUS BUILDERS & HEARTWARMING MODERN CLASSICS
  // ===========================================================================
  {
    title: 'The Rabbit Listened',
    author: 'Cori Doerrfeld',
    isbn: '9780735229358',
    vibes: ['big_feelings', 'dinos_animals'],
    accolade: 'NYT Bestseller · #1 Empathy Picture Book',
  },
  {
    title: 'Iggy Peck, Architect',
    author: 'Andrea Beaty',
    isbn: '9780810919969',
    series: 'The Questioneers',
    vibes: ['trucks_things_that_go', 'bedtime_rhyme', 'quest_catch'],
    accolade: '#1 NYT Bestselling Questioneers Series',
  },
  {
    title: 'Rosie Revere, Engineer',
    author: 'Andrea Beaty',
    isbn: '9781419708459',
    series: 'The Questioneers',
    vibes: ['trucks_things_that_go', 'big_feelings', 'bedtime_rhyme'],
    accolade: '#1 NYT Bestselling Questioneers Series',
  },
  {
    title: 'Ada Twist, Scientist',
    author: 'Andrea Beaty',
    isbn: '9781419721373',
    series: 'The Questioneers',
    vibes: ['quest_catch', 'bedtime_rhyme'],
    accolade: '#1 NYT Bestselling Questioneers Series',
  },
  {
    title: 'Jabari Jumps',
    author: 'Gaia Cornwall',
    isbn: '9780763678388',
    series: 'Jabari',
    vibes: ['big_feelings'],
    accolade: 'ALA Notable · Brave Diving-Board Favorite',
  },
  {
    title: 'Last Stop on Market Street',
    author: 'Matt de la Peña',
    isbn: '9780399257742',
    vibes: ['trucks_things_that_go', 'big_feelings'],
    accolade: 'Newbery Medal & Caldecott Honor Winner',
  },
  {
    title: 'The Wonderful Things You Will Be',
    author: 'Emily Winfield Martin',
    isbn: '9780385376716',
    vibes: ['bedtime_rhyme', 'big_feelings'],
    accolade: '4-Year #1 NYT Decade Bestseller',
  },
  {
    title: 'Wolf in the Snow',
    author: 'Matthew Cordell',
    isbn: '9781250076366',
    vibes: ['dinos_animals', 'quest_catch', 'big_feelings'],
    accolade: 'Caldecott Medal Winner',
  },
];
