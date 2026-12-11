const test = require("node:test");
const assert = require("node:assert/strict");
const { parseDateOnly } = require("../utils/bookingDates");

test("parses calendar dates without shifting timezone", () => {
    assert.equal(parseDateOnly("2026-12-09").toISOString(), "2026-12-09T00:00:00.000Z");
});

test("rejects malformed or impossible calendar dates", () => {
    for (const value of ["", "2026-2-09", "2026-02-29", "2026-13-01", null, 123]) {
        assert.equal(parseDateOnly(value), null);
    }
});
