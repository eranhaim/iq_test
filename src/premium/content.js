/**
 * Premium content that isn't a single UI string: the game catalog, the seven
 * daily workouts' texts and the five strategy articles. Game texts use i18n
 * keys (`game.{id}.*`, English fallback here); articles are whole content
 * units per language with a shared id and an update date (the spec's model),
 * with Spanish, Russian and Italian texts in articleTranslations.js.
 *
 * Nothing here claims an IQ gain or a general cognitive improvement: the games
 * measure performance in the game itself.
 */

import { ARTICLE_TRANSLATIONS } from "./articleTranslations.js";

export const CATEGORIES = [
  { id: "memory", en: "Memory" },
  { id: "attention", en: "Attention" },
  { id: "logic", en: "Logic" },
  { id: "numbers", en: "Numbers" },
  { id: "speed", en: "Reaction" },
];

/** English fallbacks for game.{id}.* keys (validated spec, section 3). */
export const GAME_TEXT = {
  lightTrail: {
    name: "Light Trail Recall",
    description: "Watch the tiles light up one by one, then retrace their order.",
    instruction: "Watch the tiles. When the board unlocks, select them in the same order.",
    example: "In the example, three tiles light up: top-left, centre, bottom-right. Then select them in that order.",
    success: "Every tile in the right place.",
    partial: "{correct} of {total} tiles were selected in the correct sequence position.",
    strategy: "Try remembering two nearby tiles as a group, then recall the move to the next group.",
    targetLabel: "Tile {n}",
    article: "chunking",
  },
  shiftedWindow: {
    name: "Shifted Window",
    description: "Study the first window, then mark the symbols that changed.",
    instruction: "Study the first board. When the second board appears, mark the tiles that changed.",
    example: "In the example, one tile changes from one shape to another. Mark it on the second board.",
    success: "You found every change, with no incorrect marks.",
    partial: "You found {hits} of {changes} changes. Incorrect marks: {falseMarks}.",
    strategy: "Try scanning both boards in the same order, one row at a time.",
    targetLabel: "Tile {n}: {symbol}",
    article: "scan-order",
  },
  launchOrder: {
    name: "Launch Order",
    description: "Put the launches in order using clues about position, precedence and adjacency.",
    instruction: "Put every card in order so that all the clues are satisfied.",
    example: "In the example, A comes before B, B before C and C before D, so the order is A, B, C, D.",
    success: "Your order satisfies every clue.",
    partial: "Your order satisfies {met} of {total} clues.",
    strategy: "Start with a clue that fixes an exact position. Then try placing a pair that must stay together.",
    targetLabel: "Card {card}",
    article: "retrieval",
  },
  ruleMachine: {
    name: "Rule Machine",
    description: "Study the input and output examples, then choose the rule that fits them all.",
    instruction: "Choose the rule that fits every example.",
    example: "In the example, 1 → 3, 3 → 5 and 6 → 8: each output is the input plus 2.",
    success: "This rule fits every example.",
    partial: "{correct} of {total} rules chosen correctly on the first try.",
    strategy: "Once you have a possible rule, look for the example most likely to rule it out.",
    targetLabel: "Rule option {letter}",
    article: "break-the-rule",
  },
  sumTrail: {
    name: "Sum Trail",
    description: "Connect neighbouring tiles from start to finish to reach the exact target sum.",
    instruction: "Build a path totaling {target} using {length} tiles, including the start and finish.",
    example: "In the example, the path goes right twice: 1 + 2 + 3 = 6, in 3 tiles.",
    success: "You reached the target.",
    partial: "Your sum was {sum}. The target was {target}.",
    strategy: "Before your next move, check what remains to reach the target and which values are still reachable.",
    targetLabel: "Tile {n}, value {value}",
    article: "retrieval",
  },
  dockScan: {
    name: "Dock Scan",
    description: "Find every symbol that matches the rule and ignore lookalikes.",
    instruction: "Mark every striped triangle.",
    example: "In the example, two striped triangles sit among hollow triangles. Mark only the striped ones.",
    success: "You marked every target and nothing else.",
    partial: "You found {hits} of {targets}. You also marked {falseMarks} distractors.",
    strategy: "Check both features before marking a tile. An empty triangle and a striped circle are different distractors.",
    targetLabel: "Tile {n}: {symbol}",
    article: "scan-order",
  },
  signalHold: {
    name: "Signal or Hold",
    description: "Respond only to the target signal and hold back when a distractor appears.",
    instruction: "Press when the target appears. When any other symbol appears, wait.",
    example: "In the example, press for the up arrow and wait when you see the circle.",
    success: "Every signal answered and every hold kept.",
    partial: "{hits} of 6 hits · {holds} of 4 correct holds · {early} early responses",
    strategy: "Confirm that it's the target first. On your next round, check accuracy alongside reaction time.",
    targetLabel: "Respond",
    article: "speed-accuracy",
  },
};

export const GAME_ORDER = ["lightTrail", "shiftedWindow", "launchOrder", "ruleMachine", "sumTrail", "dockScan", "signalHold"];

export const GAME_CATEGORY = {
  lightTrail: "memory",
  shiftedWindow: "attention",
  launchOrder: "logic",
  ruleMachine: "logic",
  sumTrail: "numbers",
  dockScan: "attention",
  signalHold: "speed",
};

export const TIMED = new Set(["lightTrail", "shiftedWindow", "signalHold"]);

/** Day focus and summary prompt (workout.day{n}.focus / .prompt). */
export const WORKOUT_TEXT = {
  1: { focus: "Getting started", prompt: "What helped more: grouping tiles, or using a clue that fixes a position?" },
  2: { focus: "Checking details", prompt: "Pause before you check and look again at a tile, a sum or an example that was easy to miss." },
  3: { focus: "Order versus speed", prompt: "The reaction game can be swapped for Dock Scan." },
  4: { focus: "Planning the first move", prompt: "Start from a clear anchor and check how it affects what is left." },
  5: { focus: "Working in small groups", prompt: "Try one row or one stretch at a time." },
  6: { focus: "Check the rule before responding", prompt: "The reaction game can be swapped for Dock Scan." },
  7: { focus: "Your own summary", prompt: "Where you have comparable rounds, look at the change within the same game and level. Otherwise, look at what you completed." },
};

/**
 * The five strategy articles. Sources as given in the content spec. Each
 * article links to the game it relates to.
 */
export const ARTICLES = [
  {
    id: "chunking",
    game: "lightTrail",
    updated: "2026-12-08",
    minutes: 2,
    source: { label: "Chase & Simon, Perception in Chess (1973)", url: "https://doi.org/10.1016/0010-0285%2873%2990004-2" },
    he: {
      title: "זכרו מסלול בקבוצות קטנות",
      body: [
        "קל לתאר מסלול קצר כ„שתי תחנות בצד שמאל, קפיצה למרכז, ואז שתי תחנות למטה”. ב„עקבות אור”, נסו לתת שם לשני חלקים של המסלול. כשהלוח נפתח, שחזרו את החלק הראשון ורק אחר כך את המעבר לחלק השני.",
        "במחקר על שחמט, מומחים זכרו טוב יותר תצורות מוכרות בעלות משמעות במשחק. הניסוי ממחיש כיצד היכרות עם מבנה יכולה לסייע בזכירה של חומר מסוים. כאן בודקים אם הקיבוץ עוזר לכם לשחזר תחנות בתרגיל.",
      ],
    },
    en: {
      title: "Remember a path in small groups",
      body: [
        "A short path is easy to describe as “two tiles on the left, a jump to the middle, then two tiles down.” In Light Trail Recall, try naming two parts of the path. When the board unlocks, retrace the first part, and only then the move to the second.",
        "In a study of chess, experts remembered familiar, meaningful positions better than novices did. It shows how knowing a structure can help you remember particular material. Here, the question is simply whether grouping helps you retrace the tiles in this exercise.",
      ],
    },
  },
  {
    id: "retrieval",
    game: "launchOrder",
    updated: "2026-12-08",
    minutes: 2,
    source: { label: "Karpicke & Roediger, The Critical Importance of Retrieval for Learning (2008)", url: "https://pubmed.ncbi.nlm.nih.gov/18276894/" },
    he: {
      title: "נסו להיזכר לפני שתציצו",
      body: [
        "אחרי קריאת טיפ, הסיטו לרגע את המבט ונסו להסביר אותו במשפט אחד. אחר כך חזרו לטקסט ובדקו מה שכחתם.",
        "במחקרים על למידה, שליפה פעילה הועילה לשימור החומר שנלמד במבחן מאוחר. אחרי המשחק, נסו להיזכר איזו אסטרטגיה הפעלתם ואיפה היא עזרה. מטרת השיטה כאן היא לזכור את האסטרטגיה שנלמדה.",
      ],
    },
    en: {
      title: "Try to recall before you peek",
      body: [
        "After reading a tip, look away for a moment and try to explain it in one sentence. Then go back to the text and check what you missed.",
        "In studies of learning, actively recalling material helped people keep it for a later test. After a game, try to recall which strategy you used and where it helped. The point here is to remember the strategy you learned.",
      ],
    },
  },
  {
    id: "scan-order",
    game: "shiftedWindow",
    updated: "2026-12-08",
    minutes: 2,
    source: { label: "Simons & Levin, Failure to Detect Changes to People During a Real-World Interaction (1998)", url: "https://doi.org/10.3758/BF03208840" },
    he: {
      title: "סרקו באותו סדר פעמיים",
      body: [
        "ב„חלון משתנה”, בחרו מסלול סריקה קבוע. למשל, עברו מהפינה העליונה שורה אחר שורה, והתמקדו בצורה של כל סמל. השתמשו באותו מסלול כשהלוח חוזר.",
        "מחקר על זיהוי שינויים הראה שאפשר להחמיץ גם שינוי בולט במהלך אינטראקציה רגילה. הסריקה השיטתית היא הצעה לתרגיל שלנו. נסו אותה בכמה לוחות ברמה זהה ובדקו גם כמה סימוני שווא הוספתם.",
      ],
    },
    en: {
      title: "Scan in the same order twice",
      body: [
        "In Shifted Window, pick a fixed scanning route. For example, go from the top corner one row at a time and focus on each symbol's shape. Use the same route when the board comes back.",
        "A study of change detection showed that people can miss even an obvious change during an ordinary interaction. A systematic scan is a suggestion for this exercise. Try it on several boards at the same level, and check how many incorrect marks you added too.",
      ],
    },
  },
  {
    id: "break-the-rule",
    game: "ruleMachine",
    updated: "2026-12-08",
    minutes: 2,
    source: { label: "Wason, On the Failure to Eliminate Hypotheses in a Conceptual Task (1960)", url: "https://doi.org/10.1080/17470216008416717" },
    he: {
      title: "חפשו דוגמה שיכולה להפיל את הכלל",
      body: [
        "אם 3 → 6, גם „הוסיפו 3” וגם „הכפילו ב־2” מתאימים. עכשיו בדקו מה קורה ל־4. כל כלל חוזה תשובה אחרת.",
        "בניסוי של Wason, משתתפים נטו לחפש דוגמאות שמאשרות את ההשערה שלהם, וכך יכלו להישאר עם כלל שגוי. ב„מכונת הכללים”, בחרו שתי אפשרויות שנראות סבירות וחפשו את הדוגמה שמבחינה ביניהן.",
      ],
    },
    en: {
      title: "Look for an example that could break the rule",
      body: [
        "If 3 → 6, both “add 3” and “multiply by 2” fit. Now check what happens to 4: each rule predicts a different answer.",
        "In Wason's experiment, people tended to look for examples that confirmed their idea, and so could stay with a wrong rule. In Rule Machine, pick two options that both look reasonable and look for the example that tells them apart.",
      ],
    },
  },
  {
    id: "speed-accuracy",
    game: "signalHold",
    updated: "2026-12-08",
    minutes: 2,
    source: { label: "Heitz, The Speed–Accuracy Tradeoff (2014)", url: "https://pubmed.ncbi.nlm.nih.gov/24966810/" },
    he: {
      title: "קראו את המהירות יחד עם הדיוק",
      body: [
        "ב„אות או המתנה”, תגובה מהירה יותר יכולה לבוא עם יותר לחיצות למסיח. השוו שני סבבים מאותה רמה ובאותו אמצעי קלט. בדקו כמה אותות זיהיתם וכמה פעמים הצלחתם להמתין.",
        "אם הייתם מהירים יותר אבל לחצתם על יותר מסיחים, נסו להמתין עד שזיהיתם את שתי תכונות המטרה. מחקרים על מהירות ודיוק מראים ששינוי בדדליין יכול לשנות את האיזון בין השניים.",
      ],
    },
    en: {
      title: "Read speed together with accuracy",
      body: [
        "In Signal or Hold, responding faster can come with more presses on distractors. Compare two rounds at the same level and with the same input method. Check how many signals you caught and how often you managed to wait.",
        "If you were faster but pressed on more distractors, try waiting until you've recognised both features of the target. Research on speed and accuracy shows that a change in the deadline can shift the balance between the two.",
      ],
    },
  },
];

/** What the scores mean, shown on the Learn page. */
export const MEASUREMENT_NOTE = {
  he: "הציונים מתארים ביצוע בתרגיל המסוים, ברמה ובתנאים שבהם שיחקתם. שיפור במשחק אינו מעיד על שינוי ב־IQ או ביכולת קוגניטיבית כללית. בניסוי מבוקר של אימון קוגניטיבי ממוחשב, המשתתפים השתפרו במשימות שתורגלו, בלי השפעה מובחנת על מדדים אחרים.",
  es: "Las puntuaciones describen tu desempeño en un ejercicio concreto, en el nivel y las condiciones en que jugaste. Mejorar en un juego no indica un cambio en el CI ni en la capacidad cognitiva general. En un ensayo controlado de entrenamiento cognitivo por ordenador, los participantes mejoraron en las tareas que practicaron, sin un efecto claro en otras medidas.",
  ru: "Результаты описывают ваши действия в конкретном упражнении, на том уровне и в тех условиях, в которых вы играли. Улучшение в игре не говорит об изменении IQ или общих когнитивных способностей. В контролируемом исследовании компьютерных когнитивных тренировок участники улучшили результаты в тех заданиях, которые тренировали, без отчётливого эффекта на другие показатели.",
  it: "I punteggi descrivono il tuo rendimento in un esercizio specifico, al livello e nelle condizioni in cui hai giocato. Migliorare in un gioco non indica un cambiamento del QI o delle capacità cognitive generali. In uno studio controllato sull'allenamento cognitivo al computer, i partecipanti sono migliorati nei compiti praticati, senza un effetto distinto su altre misure.",
  en: "Scores describe your performance in a particular exercise, at the level and under the conditions you played. Getting better at a game does not show a change in IQ or in general cognitive ability. In a controlled trial of computerised cognitive training, participants improved on the tasks they practised, without a distinct effect on other measures.",
  source: { label: "Kable et al., No Effect of Commercial Cognitive Training on Brain Activity, Choice Behavior, or Cognitive Performance (2017)", url: "https://pubmed.ncbi.nlm.nih.gov/28694338/" },
};

export const articleText = (article, lang) => article[lang] ?? ARTICLE_TRANSLATIONS[article.id]?.[lang] ?? article.en;
