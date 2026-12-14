// Synthetic, date-relative fixtures. No real mailbox, contacts or network calls.
(() => {
  "use strict";

  const self = ["You", "me@example.test"];
  const maya = ["Maya Chen", "maya@formwork.test"];
  const theo = ["Theo Brooks", "theo@kiln.test"];
  const nina = ["Nina Patel", "nina@northpier.test"];
  const luca = ["Luca Silva", "luca@fieldnote.test"];
  const jo = ["Jo Ellis", "jo@studiowren.test"];
  const elliot = ["Elliot Park", "elliot@lowtide.test"];
  const sam = ["Sam Rivera", "sam@papertrail.test"];
  const amara = ["Amara Okafor", "amara@orbitbooks.test"];

  function makeMessages(now = new Date().toISOString()) {
    const anchor = new Date(now).getTime();
    const hour = 60;
    const day = 24 * hour;
    const messages = [];

    // Rows give minutes ago, direction and plain text, oldest first in each thread.
    function thread(id, contact, subject, rows, category = "personal") {
      let parent = null;
      rows.forEach(([age, direction, body], index) => {
        const sent = direction === "out";
        const [name, from] = sent ? self : contact;
        const messageId = index ? id + "-" + index : id;
        messages.push({
          id: messageId,
          subject: index ? "Re: " + subject : subject,
          from,
          to: sent ? contact[1] : self[1],
          name,
          at: new Date(anchor - age * 60000).toISOString(),
          body: !sent && category === "personal" ? body + "\n\n" + name.split(" ")[0] : body,
          replyTo: parent,
          category
        });
        parent = messageId;
      });
    }

    thread("formwork-launch", maya, "Launch page photography", [
      [day + 126, "in", "We have two options for the opening photo. The wide studio shot shows the whole collection, and the close-up shows the joinery on the oak bench."],
      [day + 54, "out", "The studio shot leaves room for the headline on desktop. The bench gets lost when we crop it for a phone. Do we have both shots in portrait?"],
      [18, "in", "We have the bench detail in portrait and the studio shot in landscape. I’ll send the final files by Friday.\n\nCan we use the wide shot on desktop and the bench detail on mobile?"]
    ]);
    thread("kiln-proofs", theo, "Ceramic labels · print proof", [
      [4 * day + 77, "in", "The cream paper makes the clay color look a little pink. We have one more proof included in the quote."],
      [43, "out", "I’ve warmed up the background and left the glaze samples untouched. Can you approve the revised swatches before the printer starts the run?"]
    ]);
    thread("pier-map", nina, "Weekend market map", [
      [3 * hour + 11, "out", "Both entrances now have a marker and the large type version is ready for the information desk."],
      [74, "in", "The map was a hit with the vendors. We printed the large type version for each entrance as well. Thanks for getting this over so quickly."]
    ]);
    thread("fieldnote-pricing", luca, "Annual plan pricing", [
      [day + 43, "in", "The annual plan is ready for the pricing page. Our support team wants to make the renewal terms easier to spot."],
      [8 * hour, "out", "I moved the renewal details just below the total so they stay visible on small screens."],
      [2 * hour + 6, "in", "The new layout works well. Could you show the full yearly price next to the monthly equivalent before we publish?"]
    ]);
    thread("wren-signage", jo, "Gallery entrance signage", [
      [5 * hour, "in", "The entrance is narrower than the original drawing. There’s 1.2 m of usable wall between the door and the first frame."],
      [3 * hour + 12, "out", "I’ve reduced the lettering to fit the new width. Can you confirm whether the opening hours should be on the wall or the glass?"]
    ]);
    thread("lowtide-menu", elliot, "Summer menu handoff", [
      [8 * hour + 38, "out", "I’ll send the editable menu and the print PDF by Thursday. The price column now has room for longer dish names."],
      [4 * hour + 54, "in", "The extra space is great. One more thing before the handoff. Can you add a half-page version for the outside tables?"]
    ]);
    thread("papertrail-press", sam, "Press kit downloads", [
      [2 * day, "in", "The festival team wants to use the small logo in the program. They only need the black and white versions."],
      [11 * hour, "out", "Both logo files are now in the press kit along with the new spacing guide."],
      [6 * hour + 42, "in", "All set on our side. The festival program is off to the printer with the correct logo."]
    ]);
    thread("orbit-covers", amara, "Cover art for the autumn list", [
      [2 * day + 25, "in", "The illustrator finished the final three covers this morning. We have two different crops of the last one."],
      [day + 9, "out", "The tighter crop reads better in the catalog. Which version should we use for the full-page announcement?"]
    ]);
    thread("loom-brief", ["Iris Wong", "iris@loomhouse.test"], "Fabric swatch guide", [
      [2 * day + hour, "out", "The guide now groups colors by collection. It includes a page for all three of the new linen blends."],
      [day + 3 * hour, "in", "Our sales team takes the swatches to appointments. Can you make the guide fit inside the small sample boxes?"]
    ]);
    thread("studio-critique", ["Noah Reed", "noah@studio.test"], "Studio review notes", [
      [day + 6 * hour, "in", "I’ve added the notes from our studio review to the shared brief. The team picked the second direction for the new project cards."]
    ]);
    thread("grove-tins", ["Ava Martin", "ava@grove.test"], "Tea tin measurements", [
      [3 * day, "in", "Our supplier has switched the small tin to a rounded lid. Everything else in the packaging set stays the same."],
      [2 * day + 2 * hour, "out", "I’ll update the cutting guide once I have the measurements. What’s the diameter of the flat section on the new lid?"]
    ]);
    thread("relay-states", ["Kai Wilson", "kai@relayworks.test"], "Onboarding screens", [
      [3 * day + 4 * hour, "out", "The preview includes all four onboarding screens. The final screen takes people straight to their first workspace."],
      [2 * day + 8 * hour, "in", "The flow is clear on a laptop. Could you add a preview of the last screen on a smaller phone?"]
    ]);
    thread("mill-rsvp", ["Sofia Torres", "sofia@millroom.test"], "Workshop registration copy", [
      [6 * day, "in", "We’ve added a second session after lunch. Each group has twelve places and the same materials list."],
      [3 * day + 5 * hour, "out", "The registration page has a time selector now. Will both groups meet at the same entrance?"]
    ]);
    thread("luna-grid", ["Ben Adler", "ben@lunatype.test"], "Type specimen layout", [
      [6 * day + 12, "out", "I’ve put the alphabet on the left and the sample paragraphs on the right. The smallest size is now 12 points."],
      [4 * day + 19, "in", "The sample paragraphs look good. Can you include the accented characters in the alphabet grid by Wednesday?"]
    ]);
    thread("bloom-mural", ["Leila Hassan", "leila@bloomcourt.test"], "Lobby mural dimensions", [
      [7 * day, "in", "The electrician moved the light switch on the short wall this morning, so the old measurements are out of date."],
      [5 * day + 78, "out", "The new position affects where we can place the lettering. Could you send the final measurements for the short wall?"]
    ]);
    thread("cove-brochure", ["Owen Davis", "owen@covecycles.test"], "Brochure fold options", [
      [8 * day, "out", "The six-panel layout gives each bike its own spread. The four-panel version would use a comparison chart instead."],
      [6 * day + 90, "in", "The chart is easier to read at the counter. Can you prepare a four-panel proof with the commuter bikes side by side?"]
    ]);

    // Separate, completed exchanges. Delays in hours give each contact a different
    // history. All observations predate the current inbox by more than 20 days.
    function history(contact, key, pairs) {
      pairs.forEach(([delay, subject, request, response], n) => {
        const age = (28 + n * 8) * day + key * 37;
        thread("past-" + key + "-" + n, contact, subject, [
          [age, "out", request],
          [age - delay * hour, "in", response]
        ]);
      });
    }

    history(maya, 1, [
      [5, "Bench finish names", "What are the two finish names for the product page?", "Natural oak and smoked oak. Both have a matte finish."],
      [27, "Lookbook print size", "Which size did you pick for the printed lookbook?", "We picked A5 so the booklet fits in the sample box."],
      [12, "Showroom wall color", "What color will the photographer use for the backdrop?", "Warm grey. The oak samples stand out well against it."],
      [86, "Spring collection order", "Which product should lead the collection?", "We settled on the writing desk, with the bench second."],
      [44, "Studio visit schedule", "Is the showroom open for the design team on Thursday?", "Thursday works. The team has the space until noon."],
      [8, "Formwork wordmark", "Does the smaller mark look right on the packing slip?", "Yes, it’s much easier to read at this size."]
    ]);
    history(theo, 2, [
      [83, "Glaze sample selection", "Which glaze should be on the front of the postcard?", "We picked the blue glaze with the speckled rim."],
      [101, "Stockist directory", "Are the shops listed in the right order?", "Yes, the two newest shops are at the top."],
      [14, "Box insert length", "Will a folded card fit under the lid?", "Yes, we checked with a full set of cups inside."],
      [37, "Mug handle colors", "Do the handles come in both colors?", "Only white for the first run."],
      [90, "Wholesale sheet units", "Are the quantities per piece or per carton?", "Per carton. Each one holds six pieces."],
      [3, "Care card wording", "Is the care instruction ready for print?", "Yes, the studio has approved the shorter wording."]
    ]);
    history(nina, 3, [
      [9, "Vendor booth count", "How many booths are on the south side?", "There are eighteen booths and two water stations."],
      [19, "Banner dimensions", "What is the distance between the posts?", "The gap is exactly four meters."],
      [2, "Poster paper stock", "Can we use the recycled stock?", "Yes, we tested it with the blue ink."],
      [57, "Market hours update", "Has the closing time changed?", "The stalls will close at six this season."],
      [6, "Pier directory icons", "Do the icons match the signs on site?", "Yes, the set matches the new signs."],
      [30, "Market name badges", "Should we print the stall number on each badge?", "Yes, under the vendor name in bold."]
    ]);
    history(luca, 4, [
      [76, "Help center headings", "Are the new section titles approved?", "They’re approved, including the getting started section."],
      [50, "Trial dashboard layout", "Which dashboard should appear during the trial?", "The sample workspace gives a better idea of the product."],
      [28, "Workspace icon sizes", "Is the smaller square version clear enough?", "Yes, we can recognize it even on a narrow tab."],
      [114, "Team plan feature list", "Do we include shared templates on the team plan?", "Shared templates are included in both paid plans."],
      [16, "Release note graphics", "Do you need illustrations for this release?", "One illustration for the new editor is enough."],
      [52, "Product tour captions", "Is the new tour length within budget?", "Yes, it comes in at just under a minute."]
    ]);
    history(jo, 5, [
      [91, "Exhibition title cards", "Can the labels be placed under the frames?", "We have enough wall space for that placement."],
      [96, "Gallery shop bags", "How wide is the flat print area?", "The vendor measured it at 24 cm."],
      [20, "Visitor guide stock", "Can we use the same stock as the invitations?", "Yes, the printer has enough left over."],
      [113, "Catalogue page count", "Does the essay still fit on two pages?", "The edited version fits nicely on two pages."],
      [33, "Opening night program", "Is the talk before the walkthrough?", "Yes, it starts half an hour earlier."],
      [84, "Gallery floor plan", "Which rooms are open this season?", "The north and west rooms are both open."]
    ]);
    history(elliot, 6, [
      [14, "Lunch menu paper", "Are we keeping the blue paper?", "Yes, it matches the new tiles."],
      [22, "Counter display cards", "Which cakes do we need labels for?", "Lemon, chocolate and the new plum tart."],
      [42, "Patio sign placement", "Is the sign facing the street?", "It faces the courtyard now."],
      [6, "Takeaway stamp size", "Can the stamp fit the small bags?", "Yes, it fits above the fold."],
      [75, "Opening hours decal", "Are weekends included in the new hours?", "Only Saturday. Sunday stays the same."],
      [7, "Coffee tasting notes", "Does the roaster prefer the short description?", "Yes, the shorter version is more accurate."]
    ]);
    history(sam, 7, [
      [42, "Festival booth cards", "Which panel carries the studio credit?", "The last panel, opposite the map."],
      [96, "Book fair tote print", "Are both inks available for the totes?", "Only the dark blue is available."],
      [77, "Reading series poster", "Can the dates go under the illustration?", "Yes, there’s plenty of space there."],
      [103, "Stationery quantities", "How many envelopes are in the first order?", "The printer has an order for five hundred."],
      [32, "Spring catalog cover", "Is the cover title final?", "The editorial team signed off on it yesterday."],
      [85, "Library event cards", "Do the cards fit the new holders?", "The new holders take the landscape version."]
    ]);
    history(amara, 8, [
      [23, "Author portrait crops", "Is a square crop acceptable for the index?", "Yes, all portraits can use that crop."],
      [51, "Bookseller preview", "When does the preview go to bookstores?", "The first batch goes out at the end of the month."],
      [9, "Paperback spine width", "Is the new width confirmed?", "The binder confirmed 18 mm."],
      [80, "Back cover copy", "Which paragraph was removed?", "We cut the last paragraph and kept the quote."],
      [94, "Launch event leaflet", "Did the folding sample arrive?", "It arrived this morning and the fold is perfect."],
      [19, "Catalog trim marks", "Does the printer want crop marks on the proof?", "Yes, on the outside corners only."]
    ]);

    function bulk(id, name, email, subject, age, category, text) {
      thread(id, [name, email], subject, [[age, "in", text]], category);
    }
    bulk("dispatch", "The Print Desk", "weekly@printdesk.test", "Four new recycled stocks", 65, "promotion",
      "Our weekly paper guide covers four new finishes, from smooth ivory to rough flax. Unsubscribe from this newsletter at any time.");
    bulk("journal", "Margin Journal", "digest@margin.test", "This week in typography", 7 * hour, "promotion",
      "Inside this issue we visit a type foundry and compare three approaches to editorial lettering. Manage newsletter preferences or unsubscribe.");
    bulk("fair", "Eastside Design Fair", "news@eastsidefair.test", "Early passes are available", day + 98, "promotion",
      "Our early booking window is open for the weekend program. You can unsubscribe from fair updates at any time.");
    bulk("sample", "Paper Room", "offers@paperroom.test", "Save on studio sample packs", 3 * day, "promotion",
      "Seasonal offer for subscribers. Save 15% on a set of six samples this week. Unsubscribe from offers.");
    bulk("stickers", "Sticker Bundle", "deals@stickerbundle.test", "Free sticker packs today only", 5 * hour, "spam",
      "FREE GIFT! Claim your bonus bundle of mystery stickers. Limited time offer!");
    bulk("award", "Golden Pencil Club", "bonuses@goldenpencil.test", "Your studio won a prize", day + 81, "spam",
      "Congratulations! You’ve been selected for a free pencil set. Claim your prize today!");
    bulk("flyers", "Flash Flyers", "pack@flashflyers.test", "Bulk flyers at a huge discount", 4 * day, "spam",
      "Last chance! Get thousands of flyers at the lowest price ever. Act now for a free bonus!");

    return messages.sort((a, b) => b.at.localeCompare(a.at));
  }

  globalThis.ThreadDemo = { makeMessages };
})();
