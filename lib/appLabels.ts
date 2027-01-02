/**
 * The wording of the controls the landing page quotes. The app renders these
 * constants and the landing page prints the same ones, so a quoted label is
 * always one a visitor will find.
 */
export const PRODUCT_URL_LABEL = "Product URL";
export const BEST_FIRST_TEST_LABEL = "Best first test";
export const TRUTH_CHECK_PASSED_LABEL = "Truth check passed";
/** Asked after a copy or an open: the main way to record a post. */
export const PUBLISH_QUESTION = "Did you publish it?";
export const RECORD_POST_LABEL = "Yes, record this post";
/** The quiet route for a post made some other way. Always offered. */
export const ALREADY_POSTED_LABEL = "I already posted this";
/** The button of an open check: "Add 24h results". */
export const addResultsLabel = (checkpoint?: string) =>
  `Add ${checkpoint ? `${checkpoint} ` : ""}results`;
