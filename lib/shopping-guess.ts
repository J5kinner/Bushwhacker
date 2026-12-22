/**
 * Guesses which of the household's categories a shopping item belongs under.
 * A built-in Australian word list sorts the name into a fixed kind, and the kind
 * is then matched to a category by its heading words. Pure and dependency-free,
 * so it runs on the phone, per keystroke and offline.
 */

interface Kind {
  /** Words looked for in the household's category names, most preferred first. */
  headings: string;
  /** Comma-separated words and phrases that belong to this kind. */
  words: string;
}

const KINDS: Kind[] = [
  {
    // Fruit and vegetables
    headings: "fruit, vegetable, veg, veggie, produce, greengrocer",
    words: `apple, apricot, asparagus, avocado, avo, banana, basil, bean sprout, beetroot, berry,
      blackberry, blueberry, bok choy, broccoli, broccolini, brussels sprout, butternut, cabbage,
      cantaloupe, capsicum, carrot, cauliflower, celery, cherry, cherry tomato, chilli, chive,
      choy sum, coleslaw, coriander, corn, cos lettuce, courgette, cucumber, date, dill, eggplant,
      fennel, fig, fruit, garlic, ginger, grape, grapefruit, green bean, herb, honeydew, kale,
      kiwi, kiwifruit, leek, lemon, lettuce, lime, lychee, mandarin, mango, melon, mint,
      mushroom, nectarine, onion, orange, parsley, parsnip, passionfruit, pawpaw, pea, peach,
      pear, persimmon, pineapple, plum, pomegranate, potato, pumpkin, radish, raspberry, rhubarb,
      rocket, rockmelon, rosemary, salad, shallot, silverbeet, snow pea, spinach, baby spinach,
      spring onion, sprout, spud, squash, strawberry, swede, sweet potato, sweetcorn, thyme,
      tomato, turnip, vegetable, veg, veggie, watermelon, zucchini`,
  },
  {
    // Dairy and the fridge
    headings: "dairy, fridge, cheese",
    words: `milk, full cream milk, skim milk, oat milk, almond milk, soy milk, lactose free milk,
      chocolate milk, butter, margarine, cheese, cheddar, mozzarella, parmesan, feta, haloumi,
      halloumi, ricotta, brie, camembert, bocconcini, cottage cheese, cream cheese, cream,
      sour cream, thickened cream, creme fraiche, yoghurt, yogurt, yoghourt, custard, kefir,
      tofu, tempeh, hummus, tzatziki, dip`,
  },
  {
    headings: "egg, dairy, fridge",
    words: "egg, free range egg",
  },
  {
    // Fresh meat
    headings: "meat, butcher, deli",
    words: `meat, beef, chicken, pork, lamb, turkey, duck, veal, kangaroo, mince, steak, snag,
      sausage, chop, cutlet, roast, rissole, meatball, burger patty, drumstick, chicken thigh,
      chicken breast, chicken wing, thigh fillet, breast fillet, schnitzel, brisket, ribs,
      pork belly, scotch fillet, rump`,
  },
  {
    // Sliced and cured meat
    headings: "deli, meat, butcher",
    words: "ham, bacon, salami, prosciutto, chorizo, pastrami, cabanossi, kabana, devon, deli meat",
  },
  {
    headings: "seafood, fish, meat, butcher",
    words: `seafood, fish, salmon, smoked salmon, barramundi, snapper, flathead, prawn, shrimp,
      calamari, squid, mussel, oyster, scallop, crab, lobster, marinara mix, fish fillet`,
  },
  {
    headings: "bread, bakery, grain, carb",
    words: `bread, loaf, sourdough, baguette, ciabatta, focaccia, bread roll, roll, bun, bagel,
      croissant, muffin, english muffin, crumpet, wrap, tortilla, pita, pitta, naan, roti,
      flatbread, turkish bread, garlic bread, raisin toast, scone, brioche, pizza base`,
  },
  {
    // Grains, pasta, rice, legumes and breakfast
    headings: "grain, carb, pasta, rice, legume, cereal, breakfast, pantry",
    words: `pasta, spaghetti, penne, fettuccine, linguine, macaroni, lasagne sheet, gnocchi, noodle,
      egg noodle, rice, brown rice, basmati rice, couscous, quinoa, barley, polenta, flour,
      lentil, red lentil, split pea, dried bean, legume, pulses, oat, rolled oat, porridge,
      muesli, granola, cereal, weet bix, weetbix, nutri grain, corn flake, cornflake, rice bubble,
      breadcrumb, bread crumb, panko, taco shell, rice paper`,
  },
  {
    headings: "tin, can, jar, pantry",
    words: `tin, tinned, canned, jar, tinned tomato, canned tomato, diced tomato, crushed tomato,
      tomato paste, passata, tuna, tinned tuna, canned tuna, sardine, anchovy, tinned salmon,
      baked bean, chickpea, kidney bean, black bean, cannellini bean, four bean mix,
      refried bean, corn kernel, creamed corn, tinned corn, tinned fruit, tinned peach,
      tinned pineapple, coconut milk, coconut cream, condensed milk, evaporated milk, stock,
      chicken stock, beef stock, vegetable stock, stock cube, soup, olive, pickle, gherkin,
      caper, sundried tomato, sun dried tomato, sauerkraut, kimchi, fruit mince`,
  },
  {
    headings: "spread, condiment, jar, pantry",
    words: `vegemite, marmite, promite, peanut butter, almond butter, jam, marmalade, honey,
      nutella, spread, lemon butter, maple syrup, golden syrup, syrup, tahini`,
  },
  {
    headings: "sauce, condiment, pantry",
    words: `sauce, tomato sauce, bbq sauce, barbecue sauce, soy sauce, fish sauce, oyster sauce,
      sweet chilli sauce, hot sauce, sriracha, pasta sauce, apple sauce, ketchup, mayo,
      mayonnaise, aioli, mustard, relish, chutney, dressing, salad dressing, gravy, pesto,
      curry paste, marinade, kecap manis, hoisin`,
  },
  {
    headings: "oil, sauce, condiment, pantry",
    words: `oil, olive oil, vegetable oil, canola oil, sesame oil, coconut oil, rice bran oil,
      cooking spray, vinegar, red wine vinegar, white wine vinegar, balsamic`,
  },
  {
    headings: "spice, seasoning, herb, condiment, pantry",
    words: `spice, salt, pepper, black pepper, peppercorn, paprika, cumin, turmeric, cinnamon,
      nutmeg, oregano, curry powder, chilli powder, chilli flake, garlic powder, mixed herb,
      dried herb, bay leaf, bay leaves, seasoning, taco seasoning`,
  },
  {
    headings: "baking, pantry",
    words: `sugar, brown sugar, icing sugar, caster sugar, baking powder, baking soda, bicarb,
      bicarb soda, vanilla, vanilla extract, yeast, cocoa, cocoa powder, sprinkles, cake mix,
      choc chip, chocolate chip, cornflour, gelatine, desiccated coconut, sweetener`,
  },
  {
    headings: "snack, treat, confectionery, lolly, biscuit",
    words: `snack, chip, corn chip, crisp, biscuit, bikkie, cookie, tim tam, shapes, cracker,
      rice cracker, rice cake, chocolate, lolly, popcorn, pretzel, nut, almond, cashew, peanut,
      walnut, pistachio, trail mix, muesli bar, fruit bar, sultana, raisin, dried fruit,
      dried apricot, jelly, chewing gum, cake, donut, doughnut, pastry, mince pie`,
  },
  {
    headings: "frozen, freezer",
    words: `frozen, ice cream, icecream, gelato, sorbet, icy pole, ice block, ice, frozen pea,
      frozen veg, frozen veggie, frozen vegetable, frozen corn, frozen berry, frozen fruit,
      frozen mango, frozen spinach, frozen chip, hot chip, frozen pizza, pizza, frozen meal,
      frozen fish, fish finger, chicken nugget, nugget, hash brown, wedges, dim sim, dumpling,
      spring roll, sausage roll, party pie, meat pie, puff pastry, shortcrust pastry,
      filo pastry, waffle`,
  },
  {
    headings: "drink, beverage",
    words: `drink, juice, orange juice, apple juice, soft drink, lemonade, cola, coke, pepsi,
      water, sparkling water, mineral water, soda water, tonic, tonic water, cordial, kombucha,
      energy drink, sports drink, ginger beer, iced tea`,
  },
  {
    headings: "coffee, tea, drink, beverage, pantry",
    words: `coffee, coffee bean, coffee pod, instant coffee, tea, tea bag, green tea, milo,
      hot chocolate, drinking chocolate`,
  },
  {
    headings: "alcohol, liquor, booze, drink, beverage",
    words: "beer, wine, red wine, white wine, cider, gin, vodka, whisky, whiskey, rum, champagne, prosecco",
  },
  {
    headings: "cleaning, laundry, household",
    words: `detergent, dishwashing liquid, dish soap, dishwasher tablet, dishwashing tablet,
      dishwasher powder, rinse aid, washing powder, washing liquid, laundry liquid,
      laundry powder, fabric softener, stain remover, bleach, disinfectant, cleaner, spray and wipe,
      glass cleaner, toilet cleaner, fabric conditioner, sponge, scourer, dishcloth, chux, wipes, gloves`,
  },
  {
    // Household consumables
    headings: "household, cleaning, laundry",
    words: `toilet paper, toilet roll, loo paper, paper towel, tea towel, tissue, napkin, serviette, foil,
      alfoil, aluminium foil, cling wrap, glad wrap, baking paper, bin liner, bin bag,
      garbage bag, sandwich bag, zip lock bag, freezer bag, battery, light globe, light bulb,
      matches, candle`,
  },
  {
    headings: "toiletry, bathroom, personal, hygiene, pharmacy, chemist, health",
    words: `shampoo, conditioner, soap, hand soap, body wash, shower gel, toothpaste, tooth paste,
      toothbrush, tooth brush, floss, mouthwash, deodorant, razor, shaving cream, moisturiser,
      sunscreen, lip balm, cotton bud, cotton ball, tampon, sanitary pad, pads, liners,
      face wash, face cream, hand cream, baby oil, hair tie, tea tree oil`,
  },
  {
    headings: "pharmacy, chemist, medicine, health, toiletry, bathroom",
    words: `panadol, paracetamol, nurofen, ibuprofen, antihistamine, vitamin, bandaid, band aid,
      cough syrup, throat lozenge, insect repellent`,
  },
  {
    headings: "baby, nappy",
    words: `nappy, baby wipes, baby food, baby formula, formula, dummy, rusk, nappy cream`,
  },
  {
    headings: "pet, dog, cat",
    words: `pet food, dog food, cat food, fish food, bird seed, dog treat, cat treat, cat litter,
      kitty litter, dog roll, flea treatment, worming tablet, poo bag`,
  },
];

// Both the word list and what is typed go through this, so a plural only has to
// reduce to the same stem as its singular, not to a real word.
function stem(word: string): string {
  if (word.length < 3) return word;
  return word
    .replace(/ies?$/, "y")
    .replace(/oes$/, "o")
    .replace(/(ch|sh|ss|x)es$/, "$1")
    .replace(/(ch|sh|ss)e$/, "$1")
    .replace(/([^su])s$/, "$1");
}

/** The stemmed words of a name, ignoring case, accents and punctuation. */
function toWords(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(stem);
}

const LEXICON = new Map<string, string[]>();
let longestPhrase = 1;
for (const kind of KINDS) {
  const headings = toWords(kind.headings);
  for (const entry of kind.words.split(",")) {
    const words = toWords(entry);
    LEXICON.set(words.join(" "), headings);
    longestPhrase = Math.max(longestPhrase, words.length);
  }
}

/**
 * The heading words for the best match in a name: the longest phrase, and
 * between equals the one that ends last, since that word usually names the thing.
 */
function findHeadings(words: string[]): string[] | undefined {
  for (let size = Math.min(longestPhrase, words.length); size > 0; size--) {
    for (let start = words.length - size; start >= 0; start--) {
      const headings = LEXICON.get(words.slice(start, start + size).join(" "));
      if (headings) return headings;
    }
  }
}

/**
 * The household category an item name most likely belongs under, or null. Only
 * the best match counts: if its kind has no category, a weaker match is not
 * tried, because that would file the item somewhere wrong.
 */
export function guessCategory(name: string, categories: string[]): string | null {
  const headings = findHeadings(toWords(name));
  if (!headings) return null;
  const named = categories.map((category) => ({ category, words: toWords(category) }));
  for (const heading of headings) {
    const found = named.find((c) => c.words.includes(heading));
    if (found) return found.category;
  }
  return null;
}
