/**
 * Famous people shown on the offer page, lowest estimated IQ first. Edit freely.
 *
 * The site never computes or receives a visitor's score before they pay (the
 * server scores the quiz; see server/src/iq.js), so the offer chart cannot place
 * the visitor between their two nearest figures. It shows a fixed teaser: one
 * figure on each side of the hidden "you" column. These columns say nothing
 * about the visitor's actual score.
 */
export const FIGURES = [
  { id: "washington", name: "George Washington", iq: 113 },
  { id: "napoleon", name: "Napoleon Bonaparte", iq: 118 },
  { id: "lincoln", name: "Abraham Lincoln", iq: 123 },
  { id: "edison", name: "Thomas Edison", iq: 145 },
  { id: "einstein", name: "Albert Einstein", iq: 160 },
  { id: "newton", name: "Isaac Newton", iq: 190 },
];

const byId = (id) => FIGURES.find((f) => f.id === id);

/** The offer chart's three columns: a figure, the hidden "you", a figure. */
export const TEASER_COLUMNS = [byId("napoleon"), { id: "you" }, byId("einstein")];
