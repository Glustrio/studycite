// Citation-accuracy eval cases.
//
// Each case asks a question whose answer lives on exactly ONE known page of
// samples/cell-biology.pdf (built by scripts/gen-samples.ts). The eval asserts
// that the answer's citations point at the expected page — a WRONG citation is
// the failure we most care about catching, since a wrong citation is worse than
// no answer.

export interface EvalCase {
  id: string;
  question: string;
  /** The page the correct answer is on (1-indexed). */
  expectedPage: number;
  /** A substring we expect to see cited (case-insensitive), optional. */
  expectCitedTextIncludes?: string;
}

export const CASES: EvalCase[] = [
  {
    id: "mitochondrion-powerhouse",
    question: "What is the powerhouse of the cell?",
    expectedPage: 2,
    expectCitedTextIncludes: "powerhouse",
  },
  {
    id: "photosynthesis-location",
    question: "Where does photosynthesis occur in a plant cell?",
    expectedPage: 3,
    expectCitedTextIncludes: "chloroplast",
  },
  {
    id: "mitosis-phases",
    question: "What are the four phases of mitosis?",
    expectedPage: 4,
    expectCitedTextIncludes: "prophase",
  },
  {
    id: "who-observed-cells",
    question: "Who first observed cells and in what year?",
    expectedPage: 1,
    expectCitedTextIncludes: "Hooke",
  },
  {
    id: "not-in-material",
    question: "What is the capital of France?",
    // Not in the material at all — expect NO citation (answer should decline).
    expectedPage: -1,
  },
];
