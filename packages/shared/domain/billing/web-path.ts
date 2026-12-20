/**
 * The web address of the student's billing page (statement and checkout),
 * relative to the label's web origin.
 *
 * The one place the path is written (RFC 0031 §9): the API's reminder pay line
 * and the checkout return address, and the web's own links, all read it — so
 * moving the page is a one-line change instead of a search.
 */
export const WEB_BILLING_PATH = '/billing';
