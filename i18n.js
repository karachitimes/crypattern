(function (globalScope) {
  "use strict";

  // English text is the key; anything missing here simply stays in English.
  // {name} marks a value filled in at run time.
  const ROMAN_URDU = {
    // Header and navigation
    "Local & Private": "Sirf isi phone par",
    "Ready • Local Only": "Tayyar • Sirf isi phone par",
    "Offline Mode Active": "Offline chal rahi hai",
    "+ Baby": "+ Bacha",
    "Active baby profile": "Chuna hua bacha",
    "No baby yet": "Abhi koi bacha nahi",
    "Primary Navigation": "Menu",
    "Analyze": "Jaanch",
    "Analyze Cry": "Rone ki jaanch",
    "History": "Record",
    "Profiles": "Bachay",
    "Baby Profiles": "Bachon ke profile",
    "Settings": "Settings",

    // Reasons
    "Hungry": "Bhook",
    "Feeding rhythm or overdue feed": "Doodh ka waqt ho gaya ya guzar gaya",
    "Sleepy / Tired": "Neend / Thakan",
    "Over-tired, long wake window": "Der se jaag raha hai, thak gaya",
    "Discomfort / Diaper": "Be-arami / Diaper",
    "Wet diaper, temperature, tight clothes": "Geela diaper, garmi sardi, tang kapray",
    "Needs Soothing": "Godi / Tasalli",
    "Wants holding, closeness, or calm": "Godi, qurbat ya sukoon chahta hai",
    "Gas / Burp": "Gas / Dakaar",
    "Post-feed discomfort or trapped air": "Doodh ke baad takleef ya hawa phansi hui",
    "Pain / Unwell": "Dard / Tabiyat kharab",
    "Sudden sharp cry — check baby closely": "Achanak tez cheekh: bachay ko ghaur se dekhen",

    // Capture
    "Create Your First Baby Profile": "Pehle bachay ka profile banayen",
    "CryPattern keeps each baby's voice fingerprints and history completely separate on this device. No cloud, no mock data.":
      "CryPattern har bachay ki awaz aur record isi phone par alag alag rakhti hai. Kuch internet par nahi jata.",
    "Add Baby Profile": "Bachay ka profile banayen",
    "1. Record or Upload the Cry": "1. Rona record ya upload karen",
    "Record 3–10 seconds, or upload an audio or video clip. With the camera on, start before the crying peaks so quiet lip movements are seen too. Everything stays on this device.":
      "3 se 10 second record karen, ya audio ya video upload karen. Camera on ho to rona tez hone se pehle shuru karen, taake honton ki khamosh harkat bhi nazar aaye. Sab kuch isi phone par rehta hai.",
    "Read the face too (camera)": "Chehra bhi dekhen (camera)",
    "Which camera": "Kaunsa camera",
    "Back camera": "Pichla camera",
    "Front camera": "Samne wala camera",
    "Record Live": "Record karen",
    "Stop & Analyze": "Rok kar jaanch karen",
    "Upload Audio / Video": "Audio / video upload karen",
    "Ready to listen": "Sunne ke liye tayyar",
    "Recording baby cry…": "Rona record ho raha hai…",
    "No audio captured": "Koi awaz record nahi hui",
    "Analyzing audio locally…": "Awaz ki jaanch ho rahi hai…",
    "Checking for a baby's cry (first time takes longer)…": "Dekh rahe hain ke yeh bachay ka rona hai (pehli dafa zyada waqt lagega)…",
    "Loading face reader (first time takes longer)…": "Chehra dekhne wala hissa khul raha hai (pehli dafa zyada waqt lagega)…",
    "Reading face… {pct}%": "Chehra dekh rahe hain… {pct}%",
    "Looking for the baby's face…": "Bachay ka chehra dhoond rahe hain…",
    "Face found: reading lips, eyes and brows": "Chehra mil gaya: hont, aankhen aur bhanwen dekh rahe hain",
    "Analysis complete — confirm or label below": "Jaanch mukammal: neeche wajah chunen",
    "Saved locally — ready for next cry": "Isi phone par save ho gaya. Aglay rone ke liye tayyar",
    "Face reading could not start, so only sound is being recorded.": "Chehra dekhna shuru nahi ho saka, is liye sirf awaz record ho rahi hai.",
    "Could not read the face in this video: {error}": "Is video mein chehra nahi parha ja saka: {error}",
    "Could not open this clip ({error}). Try WAV, MP3, M4A, or live recording.": "Yeh clip nahi khul saki ({error}). WAV, MP3, M4A ya live recording aazmayen.",
    "Microphone access requires HTTPS (like GitHub Pages) or localhost. You can also upload an audio file.":
      "Mic ke liye HTTPS wali site zaroori hai. Aap audio file upload bhi kar sakte hain.",
    "Microphone or camera permission was denied or unavailable ({error}).": "Mic ya camera ki ijazat nahi mili ({error}).",
    "unknown error": "wajah maloom nahi",

    // Care context
    "Hours since last feed": "Doodh piye kitne ghantay hue",
    "Hours awake since last sleep": "Kitne ghantay se jaag raha hai",
    "Diaper status": "Diaper ka haal",
    "Not checked": "Nahi dekha",
    "Clean / dry": "Saaf / khushk",
    "Wet / dirty": "Geela / ganda",
    "Burped after last feed?": "Doodh ke baad dakaar li?",
    "Not sure": "Yaad nahi",
    "Yes": "Haan",
    "No": "Nahi",
    "Optional note": "Note (zaroori nahi)",
    "e.g. 2.5": "maslan 2.5",
    "e.g. 1.5": "maslan 1.5",
    "e.g. arching back, rubbing eyes, woke suddenly": "maslan kamar akra raha hai, aankhen mal raha hai, achanak jaaga",

    // Result
    "3. Detection & Pattern Result": "3. Nateeja",
    "Cry Gate": "Rone ka nishan",
    "Voiced Sec": "Awaz (sec)",
    "Pitch (F0)": "Sur (F0)",
    "This sounds like a baby crying.": "Yeh bachay ke rone ki awaz lagti hai.",
    "This does not sound like a baby crying.": "Yeh bachay ke rone ki awaz nahi lagti.",
    "Newborn cry-range harmonics and pitch detected.": "Awaz ka sur rone jaisa hai.",
    "Recording is too short. Capture at least 1–3 seconds of crying.": "Recording bohat choti hai. Kam az kam 1 se 3 second ka rona record karen.",
    "Audio is nearly silent. Move the phone closer to the baby and try again.": "Awaz taqreeban khamosh hai. Phone bachay ke qareeb la kar dobara karen.",
    "No sustained sound detected. Record 2–5 seconds closer to the baby.": "Koi musalsal awaz nahi mili. Bachay ke qareeb 2 se 5 second record karen.",
    "Very little pitched infant cry sound detected (likely room noise, silence, or adult speech).": "Rone jaisi awaz bohat kam mili (shayad kamray ka shor, khamoshi ya baron ki baat-cheet).",
    "Energy falls mostly outside the newborn cry band (300–3200 Hz).": "Awaz zyada tar rone ki had (300–3200 Hz) se bahar hai.",
    "Cry confidence is below your sensitivity gate. Lower the gate or record closer.": "Rone ka nishan kamzor hai. Settings mein sensitivity barhayen ya qareeb se record karen.",
    "Nothing to learn from this clip, so it cannot be saved.": "Is clip se kuch seekha nahi ja sakta, is liye yeh save nahi hogi.",
    "Tap what actually soothed your baby. Only verified labels train this baby's model.": "Jis cheez se bacha chup hua woh dabayen. App sirf isi se seekhti hai.",
    "Confirm: {name}": "Haan, {name}",

    // Percentages
    "2. Feeding, Sleep and Diaper": "2. Doodh, neend aur diaper",
    "These facts matter most for the percentages. Fill in what you know.":
      "Percentage par sab se zyada asar in baton ka hota hai. Jo maloom ho woh likhen.",
    "Yes, this was my baby crying": "Haan, yeh mera bacha ro raha tha",
    "If it really was your baby, tap the button and the app will work out the reason.":
      "Agar yeh waqai aap ka bacha tha to button dabayen, app wajah ka andaza lagayegi.",
    "You confirmed that this was your baby crying.": "Aap ne bataya ke yeh aap ka bacha ro raha tha.",
    "Most likely: {name}, about {pct}%.": "Sab se zyada imkaan: {name}, taqreeban {pct}%.",
    "Check the urgent signs below now.": "Neeche khatray ki nishaniyan foran dekhen.",
    "When the app was this sure before, it was right {right} of {total} times.":
      "Pehle jab app ko itna yaqeen tha to {total} mein se {right} dafa sahi nikli.",
    "Not sure yet. Closest: {name}, about {pct}% (a suggestion needs {min}%).":
      "Abhi yaqeen nahi. Sab se qareeb: {name}, taqreeban {pct}% (mashware ke liye {min}% chahiye).",
    "Fill in feeding, sleep and diaper above, and tap the signs you see below. The percentages update at once.":
      "Upar doodh, neend aur diaper likhen, aur neeche jo nishani nazar aaye woh dabayen. Percentage foran badlegi.",
    "Nothing is known about this cry yet, so every reason is equally likely.": "Is rone ke baray mein abhi kuch maloom nahi, is liye har wajah ka imkaan barabar hai.",
    "Based on: {notes}.": "Buniyad: {notes}.",
    "The sound itself does not point to a reason yet.": "Sirf awaz se abhi wajah ka pata nahi chalta.",
    "An estimate, not a diagnosis.": "Yeh andaza hai, tashkhees nahi.",
    "{count} earlier cries of this baby": "Is bachay ke pehle ke {count} rone",
    "Last feed {hours}h ago": "Doodh {hours} ghantay pehle",
    "Awake for {hours}h": "{hours} ghantay se jaag raha hai",
    "Diaper is wet": "Diaper geela hai",
    "Diaper is dry": "Diaper khushk hai",
    "Has burped": "Dakaar le li",
    "Has not burped": "Dakaar nahi li",
    "Sounds like earlier \"{name}\" cries (right {right} of {total} times in the self-check)":
      "Awaz pehle ke \"{name}\" wale rone jaisi (jaanch mein {total} mein se {right} dafa sahi)",
    "{name}: {count} cries saved. The sound of {labels} reasons can be compared.":
      "{name}: {count} rone save. {labels} wajahon ki awaz milayi ja sakti hai.",
    "{name}: percentages already work and improve with every saved cry. To compare sounds too, save at least {min} cries each for {labels} reasons.":
      "{name}: percentage abhi se chalti hai aur har save kiye rone se behtar hoti hai. Awaz bhi milane ke liye {labels} wajahon ke kam az kam {min} {min} rone save karen.",
    "This is better than guessing, so sound counts in the percentages.":
      "Yeh andazay se behtar hai, is liye awaz bhi percentage mein shamil hai.",
    "This does not yet beat guessing, so sound is left out of the percentages.":
      "Yeh abhi andazay se behtar nahi, is liye awaz percentage mein shamil nahi.",
    "Suggest a reason only from this chance:": "Wajah sirf is imkaan se upar batayen:",
    "Below this chance the app shows the percentages but does not pick a reason.":
      "Is se kam ho to app percentage dikhati hai magar wajah nahi chunti.",
    "Saved cries needed per reason before sounds are compared:": "Awaz milane se pehle har wajah ke kitne rone chahiye:",
    "Percentages: this baby's record, care times and visible signs. Sound counts only after it beats guessing for this baby.":
      "Percentage: bachay ka record, doodh/neend/diaper aur nazar aane wali nishaniyan. Awaz tab shamil hoti hai jab is bachay par andazay se behtar sabit ho.",

    // Face
    "What the Face Showed": "Chehre par kya nazar aaya",
    "Babies do not form words with their lips, so this describes signs, not sentences.": "Bachay honton se lafz nahi banate. Yeh nishaniyan hain, jumlay nahi.",
    "The baby's face was not visible long enough to read. Hold the phone closer, in good light, with the whole face in view.":
      "Chehra itni der nazar nahi aaya ke parha ja sake. Phone qareeb rakhen, roshni achi ho aur poora chehra samne ho.",
    "Face seen {seen}% of the time. Mouth open {open}%, eyes narrow or shut {shut}%.":
      "Chehra {seen}% waqt nazar aaya. Munh {open}% waqt khula, aankhen {shut}% waqt tang ya band.",
    "Lips opened and closed {count} times without sound": "Hont {count} dafa bina awaz ke khule aur band hue",
    "Lips opened and closed {count} times without sound ({before} before crying began)": "Hont {count} dafa bina awaz ke khule aur band hue ({before} dafa rone se pehle)",
    "Possible early hunger cue. Check when the last feed was.": "Bhook ka mumkin ibtidai ishara. Dekhen aakhri dafa doodh kab piya tha.",
    "Long, quiet, wide mouth opening (looks like a yawn)": "Munh der tak khamoshi se poora khula (jamai lagti hai)",
    "May be tired. Babies also yawn at other times, such as before a feed.": "Shayad thaka hua hai. Bachay doosre waqt bhi jamai lete hain, maslan doodh se pehle.",
    "Eyes mostly closed while quiet": "Khamoshi mein aankhen zyada tar band",
    "The baby may be drowsy.": "Shayad bachay ko neend aa rahi hai.",
    "Strong distress face: eyes squeezed, brows pulled down, mouth wide open": "Sakht pareshani wala chehra: aankhen bheenchi, bhanwen neeche, munh khula",
    "The baby is very upset. This face appears with pain, but the same face appears with other distress, so it cannot tell you the cause. Check the baby and the urgent signs below.":
      "Bacha bohat pareshan hai. Aisa chehra dard mein hota hai, magar doosri pareshani mein bhi, is liye wajah is se pata nahi chalti. Bachay ko aur neeche di gayi khatray ki nishaniyan dekhen.",
    "No clear face sign": "Chehre par koi saaf nishani nahi",
    "This does not mean nothing is wrong. A calm face does not rule out pain.": "Is ka matlab yeh nahi ke sab theek hai. Pur-sukoon chehre ke saath bhi dard ho sakta hai.",

    // Replay
    "Watch the Cry, Measured": "Rona dekhen, naap ke saath",
    "Blue: the sound. Orange: its pitch.": "Neela: awaz. Narangi: awaz ka sur.",
    "These are measurements, not a translation. No app can turn a cry into sentences.":
      "Yeh naap hain, tarjuma nahi. Koi app rone ko jumlon mein nahi badal sakti.",
    "Pitch {hz} Hz": "Sur {hz} Hz",
    "Crying": "Ro raha hai",
    "Sound": "Awaz",
    "louder": "pehle se tez",
    "softer": "pehle se halka",
    "pitch about {hz} Hz": "sur taqreeban {hz} Hz",
    "Quiet for {n} seconds": "{n} second khamosh",
    "face or mouth hidden": "chehra ya munh chhupa hua",
    "Face not visible": "Chehra nazar nahi aa raha",
    "Mouth wide open": "Munh poora khula",
    "Mouth open": "Munh khula",
    "Mouth nearly closed": "Munh taqreeban band",
    "Eyes shut": "Aankhen band",
    "Eyes narrow or shut": "Aankhen tang ya band",
    "Eyes open": "Aankhen khuli",

    // What calmed the baby
    "What Calms the Baby? Try One at a Time": "Bacha kis cheez se chup hota hai? Ek ek kar ke aazmayen",
    "Feeding": "Doodh",
    "Burping": "Dakaar",
    "Diaper or clothes": "Diaper ya kapray",
    "Holding": "Godi",
    "Rocking to sleep": "Jhula kar sulana",
    "Offer a feed": "Doodh dein",
    "Hold upright and burp the baby": "Bachay ko seedha pakar kar dakaar dilwayen",
    "Check the diaper, heat or cold, and tight clothes": "Diaper, garmi sardi aur tang kapray dekhen",
    "Hold the baby close and walk steadily": "Godi mein seenay se laga kar aaram se chalte rahen",
    "Quiet and dim light": "Khamoshi aur kam roshni",
    "Dim the light, lower the noise, hold close and repeat the same soft words":
      "Roshni aur shor kam karen, seenay se lagayen aur wahi narm alfaz dohrate rahen",
    "Crying is a late sign of hunger. Hands at the mouth and searching come earlier.":
      "Rona bhook ka der wala ishara hai. Haath munh par aur doodh dhoondna is se pehle aata hai.",
    "In a small study of 21 babies, 5 minutes of walking calmed them and sitting still did not. If the baby falls asleep, sit for 5 to 8 minutes, then lay them on their back.":
      "21 bachon ki chhoti study mein 5 minute chalne se bachay chup hue, sirf baithne se nahi. So jaye to 5 se 8 minute baithen, phir kamar ke bal litayen.",
    "A baby who has had too much noise or play usually does not settle with new toys or new positions.":
      "Shor ya khel se thaka bacha aam tor par naye khilone ya nayi position se chup nahi hota.",
    "If you swaddle: on the back, loose at the hips, not in hot weather, and stop at the first sign of rolling.":
      "Kapray mein lapeten to: kamar ke bal, koolhon par dheela, garmi mein nahi, aur karwat lene ki pehli nishani par chhor den.",
    "Practical rule: stay with one thing for about {n} minutes. Change sooner if the baby gets more upset.":
      "Amali usool: ek tareeqa taqreeban {n} minute tak karen. Bacha zyada pareshan ho to jaldi badal den.",
    "Start {n} minute timer": "{n} minute ka timer",
    "Keep going: {time}": "Karte rahen: {time}",
    "{n} minutes are over. Still crying? Try the next step.": "{n} minute ho gaye. Abhi bhi ro raha hai? Agla qadam aazmayen.",
    "Dim the light and rock gently. Then lay the baby on their back in their own cot":
      "Roshni kam karen aur narmi se jhulayen. Phir bachay ko us ke apne bistar par kamar ke bal litayen",
    "Under 2 minutes": "2 minute se kam",
    "2 to 10 minutes": "2 se 10 minute",
    "Over 10 minutes": "10 minute se zyada",
    "Did not work: {steps}": "Kaam nahi aaya: {steps}",
    "Settled with: {step}. How long did it take?": "Is se chup hua: {step}. Kitni der lagi?",
    "Settled with: {step}": "Is se chup hua: {step}",
    "Wait a few minutes before you choose. A hungry baby can settle in arms for a moment and then cry again.":
      "Chunne se pehle chand minute dekhen. Bhooka bacha godi mein thori der chup ho kar phir ro sakta hai.",
    "Started crying again": "Phir rone laga",
    "Nothing has worked yet. Check the urgent signs below, and call a doctor if you are worried.":
      "Abhi tak kuch kaam nahi aaya. Neeche khatray ki nishaniyan dekhen, aur fikr ho to doctor se baat karen.",
    "If you feel overwhelmed, lay the baby on their back in the cot and step away for a few minutes. Never shake a baby.":
      "Agar aap bohat pareshan hon to bachay ko bistar par kamar ke bal lita kar chand minute alag ho jayen. Bachay ko kabhi na jhanjhoren.",
    "Start again": "Dobara shuru karen",
    "Step {n} of {total}: {action}": "Qadam {n} / {total}: {action}",
    "Worked {worked} of the {tried} times you tried it recently.": "Haal hi mein {tried} mein se {worked} dafa kaam aaya.",
    "Not tried yet for this baby.": "Is bachay par abhi nahi aazmaya.",
    "Baby settled": "Chup ho gaya",
    "Did not work, next": "Kaam nahi aaya, agla",
    "What Calmed This Baby": "Yeh bacha kis se chup hua",
    "In the last {total} cries recorded step by step, {worked} settled with: {step}.":
      "Qadam ba qadam likhe gaye pichle {total} rone mein se {worked} is se chup hue: {step}.",
    "Nothing has settled the baby yet in the {total} cries recorded step by step.":
      "Qadam ba qadam likhe gaye {total} rone mein abhi kisi cheez se chup hona nahi likha gaya.",
    "That is still too few to see a habit.": "Aadat samajhne ke liye yeh abhi kam hain.",
    "worked {worked} of {tried} tries": "{tried} mein se {worked} dafa kaam aaya",
    "These are counts from your own records, not a prediction.": "Yeh aap ke apne record ki ginti hai, andaza nahi.",
    "Or choose the reason yourself": "Ya wajah khud chunen",

    // Clues, rhythm and age
    "What do you see? Tap all that fit.": "Aap kya dekh rahe hain? Jo theek ho woh dabayen.",
    "Hands at the mouth, sucking or searching": "Haath munh par, choosna ya doodh dhoondna",
    "Turns away, arches, or holds stiff hands away from the face": "Munh pherna, kamar akrana, ya haath akre hue chehre se door",
    "Yawning or rubbing eyes": "Jamai lena ya aankhen malna",
    "Popular \"baby sounds\" tips (not proven)": "Mashhoor \"bachay ki awazen\" (sabit nahi)",
    "No independent study has shown that these sounds reveal the reason. Tap what you hear, and the app will count whether it comes true for your baby. It does not change the suggestions.":
      "Kisi azaad study ne sabit nahi kiya ke yeh awazen wajah batati hain. Jo sunen woh dabayen, app ginegi ke aap ke bachay par sach nikla ya nahi. Is se mashwara nahi badalta.",
    "\"Neh\" (said to mean hungry)": "\"Neh\" (kehte hain: bhook)",
    "\"Owh\" (said to mean sleepy)": "\"Owh\" (kehte hain: neend)",
    "\"Heh\" (said to mean discomfort)": "\"Heh\" (kehte hain: be-arami)",
    "\"Eairh\" (said to mean lower gas)": "\"Eairh\" (kehte hain: pait ki gas)",
    "\"Eh\" (said to mean needs a burp)": "\"Eh\" (kehte hain: dakaar)",
    "Noticed: {clues}": "Dekha ya suna: {clues}",
    "Tips Tested on Your Baby": "Aap ke bachay par in baton ka test",
    "When you noticed a clue, did the step it points to really work?": "Jab yeh nishani mili to kya us ka bataya hua tareeqa waqai kaam aaya?",
    "What you try first also affects these counts, so treat them as a hint.": "Aap pehle kya aazmate hain, us ka bhi is ginti par asar hota hai. Is liye ise ishara samjhen.",
    "With this clue: {step} worked {hits} of {noted} times.": "Is nishani ke saath: {step} {noted} mein se {hits} dafa kaam aaya.",
    "Without it: {hits} of {noted} times.": "Is ke baghair: {noted} mein se {hits} dafa.",
    "It seems to hold for this baby.": "Is bachay par yeh baat sahi lagti hai.",
    "Not shown for this baby so far.": "Is bachay par abhi sabit nahi hui.",
    "Each cry sound lasts about {n} seconds.": "Rone ki har awaz taqreeban {n} second ki hai.",
    "Pauses last about {n} seconds.": "Beech ka waqfa taqreeban {n} second hai.",
    "About {n} cry sounds a minute.": "Ek minute mein taqreeban {n} awazen.",
    "The pitch is rising.": "Sur barh raha hai.",
    "The pitch is falling.": "Sur kam ho raha hai.",
    "The cry sounds are longer than usual for this baby.": "Rone ki awazen is bachay ke mamool se lambi hain.",
    "The cry sounds are shorter than usual for this baby.": "Rone ki awazen is bachay ke mamool se choti hain.",
    "This describes the cry, not its reason. A mild cry does not mean all is well.": "Yeh rone ka andaz hai, wajah nahi. Halka rona is ka saboot nahi ke sab theek hai.",
    "What Is Common at This Age": "Is umar mein kya aam hai",
    "Crying is usually at its highest in the first 6 to 8 weeks: about 2 hours a day on average, much less or more for some babies.":
      "Pehle 6 se 8 haftay rona aam tor par sab se zyada hota hai: ausatan din mein 2 ghantay, kuch bachon mein bohat kam ya zyada.",
    "Crying usually eases by about 3 months.": "Rona aam tor par 3 mahine tak kam ho jata hai.",
    "By this age crying averages about half an hour to an hour a day.": "Is umar mein rona ausatan din mein aadhe se ek ghanta hota hai.",
    "Crying more in the afternoon and evening is common.": "Dopehar ke baad aur shaam ko zyada rona aam hai.",
    "Newborns usually feed 8 to 12 times or more in 24 hours. Follow the hunger signs, not only the clock.":
      "Naye paida bachay 24 ghantay mein aam tor par 8 se 12 dafa ya zyada doodh peete hain. Sirf ghari nahi, bhook ki nishaniyan dekhen.",
    "In your records, {evening} of {total} live recordings were between 4 pm and midnight.": "Aap ke record mein {total} live recordings mein se {evening} shaam 4 se raat 12 ke beech thin.",
    "These averages come mostly from Western countries. Your baby's own usual days matter more. A sudden change is a reason to call a doctor.":
      "Yeh ausat zyada tar maghribi mulkon ki hai. Aap ke bachay ka apna mamool zyada ahem hai. Achanak tabdeeli ho to doctor se baat karen.",

    // Urgent signs
    "Get medical help now if you see any of these": "In mein se kuch bhi nazar aaye to foran doctor ke paas jayen",
    "These matter more than anything this app shows. Call your local emergency number or go to a doctor.": "Yeh nishaniyan app ke har nateejay se zyada ahem hain. Emergency number par call karen ya doctor ke paas jayen.",
    "Temperature 38°C or more in a baby under 3 months, or 39°C or more at 3–6 months": "3 mahine se chhote bachay ko 38°C ya zyada bukhar, ya 3 se 6 mahine ke bachay ko 39°C ya zyada",
    "Temperature below 36°C": "Jism ka darja 36°C se kam",
    "Trouble breathing, or blue, grey or blotchy skin": "Saans mein mushkil, ya jild neeli, sarmai ya dhabbay wali",
    "Floppy, very hard to wake, or having a fit (seizure)": "Jism dheela, bohat mushkil se jaagna, ya jhatke (daura)",
    "A weak, high-pitched or non-stop cry that is not normal for your baby": "Kamzor, bohat bareek ya lagatar rona jo aap ke bachay ke liye mamool nahi",
    "A rash that does not fade when pressed, or a bulging soft spot on the head": "Aise daanay jo dabane se halkay na hon, ya sar ka naram hissa phoola hua",
    "No wet nappy for 8 hours": "8 ghantay se diaper geela nahi hua",

    // Training
    "Training Progress for Active Baby": "Is bachay ke baray mein app ne kitna seekha",
    "Self-check on saved cries: the match was right {right} of {total} times. Always answering the most common reason would be right {guess} times.":
      "Save kiye hue rone par jaanch: mel {total} mein se {right} dafa sahi nikla. Har dafa sab se aam wajah kehne se {guess} dafa sahi hota.",
    "{count} older cries stay in History but are not used for matching, because the way sound is measured has improved.":
      "{count} purane rone Record mein mojood hain magar milane mein istemal nahi hote, kyunke awaz naapne ka tareeqa behtar kiya gaya hai.",
    "{count} / {min} ready": "{count} / {min} tayyar",

    // History
    "Cry Log & Real Feedback Stats": "Rone ka record",
    "Verified Cries": "Save rone",
    "Confirmed Hits": "Sahi ishare",
    "Real Accuracy": "Sahi hone ki sharah",
    "Filter by label": "Wajah ke hisaab se dekhen",
    "All categories": "Sab wajahen",
    "Add a baby profile first to record cry logs.": "Pehle bachay ka profile banayen.",
    "No cry logs recorded yet for this baby.": "Is bachay ka abhi koi record nahi.",
    "Uploaded": "Upload",
    "Live camera": "Camera",
    "Live mic": "Mic",
    "Confirmed suggestion": "Ishara sahi tha",
    "Corrected from {name}": "Pehle ishara tha: {name}",
    "Feed: {hours}h ago": "Doodh: {hours} ghantay pehle",
    "Awake: {hours}h": "Jaag raha: {hours} ghantay",
    "Diaper wet": "Diaper geela",
    "Face: {signs}": "Chehra: {signs}",
    "Change to: {name}": "Badal kar: {name}",
    "Update": "Badlen",
    "Delete": "Mitayen",

    // Profiles
    "Supports multiple infants and twins with isolated models.": "Ek se zyada bachay aur jurwan bhi. Har bachay ka record alag.",
    "+ Add Baby": "+ Bacha shamil karen",
    "No baby profiles yet. Tap '+ Add Baby' to create one.": "Abhi koi profile nahi. '+ Bacha shamil karen' dabayen.",
    "{name} (Active)": "{name} (chuna hua)",
    "{count} cries logged": "{count} rone save",
    "Switch": "Chunen",
    "Edit": "Tabdeeli",
    "Edit Baby Profile": "Profile mein tabdeeli",
    "Baby's name or nickname *": "Bachay ka naam *",
    "e.g. Baby A / Zain": "maslan Zain",
    "Birth date (optional)": "Paidaish ki tareekh (zaroori nahi)",
    "Note (optional, e.g. Twin A)": "Note (zaroori nahi)",
    "Cancel": "Rehne den",
    "Save Profile": "Save karen",
    "Age not set": "Umar nahi likhi",
    "Expected soon": "Jald paidaish",
    "{n} days old": "{n} din",
    "{n} weeks old": "{n} haftay",
    "{n} months old": "{n} mahine",
    "Baby name is required.": "Bachay ka naam zaroori hai.",

    // Settings
    "Language": "Zaban",
    "Detection & Learning Settings": "Pehchan aur seekhne ki settings",
    "Cry gate sensitivity:": "Rona pakarne ki sensitivity:",
    "Higher sensitivity lets softer cries through; lower rejects more room noise.": "Zyada karen to halka rona bhi pakra jayega; kam karen to shor kam pakra jayega.",
    "Save raw audio clips locally": "Asal awaz isi phone par save karen",
    "Off by default to keep phone storage tiny. Fingerprints are always saved.": "Jagah bachane ke liye band hai. Awaz ke number hamesha save hote hain.",
    "Light theme (daytime mode)": "Roshan rang (din ke liye)",
    "Default is calm dark mode for night feeds.": "Raat ke liye gehra rang pehle se laga hai.",
    "Backup & Device Data": "Backup aur data",
    "Everything lives in IndexedDB (": "Sab kuch browser ke andar (",
    "v1) inside your browser. Export JSON backups regularly so clearing browser data never erases your learning.": "v1) mein rehta hai. Backup banate rahen, taake browser saaf karne se record na mitay.",
    "Export JSON Backup": "Backup banayen",
    "Import JSON Backup": "Backup wapas layen",
    "Wipe All Local Data": "Sara data mitayen",
    "Storage: protected. The browser will not clear this data by itself.": "Data mehfooz hai. Browser ise khud nahi mitayega.",
    "Storage: not protected yet. The browser may clear this data if the phone runs low on space, so keep backups. Installing the app helps.":
      "Data abhi poori tarah mehfooz nahi. Phone mein jagah kam ho to browser ise mita sakta hai, is liye backup rakhen. App install karne se madad milti hai.",
    "Privacy & Engine Info": "Privacy aur app ke baray mein",
    "Stage 1: YAMNet baby-cry detector on this device, with a pitch-based gate as fallback.": "Pehla qadam: YAMNet isi phone par dekhta hai ke rona hai ya nahi.",
    "Stage 2: 35-feature acoustic fingerprint (13 MFCC means/stds, F0 pitch, spectral & rhythm metrics).": "Doosra qadam: awaz ke 35 number naapay jate hain.",
    "Face (optional): MediaPipe Face Landmarker, on this device. Camera pictures are measured and discarded, never saved.": "Chehra (marzi se): MediaPipe, isi phone par. Camera ki tasveer naap kar phenk di jati hai, save nahi hoti.",
    "Note: CryPattern is an observational parenting aid — not a medical device.": "Note: yeh app walidain ki madad ke liye hai, ilaj ya tashkhees ke liye nahi.",

    // Messages and dialogs
    "Import Backup": "Backup wapas layen",
    "Merge with existing": "Mojooda data mein milayen",
    "Replace all": "Sab badal den",
    "Backup contains {profiles} baby profile(s) and {samples} cry sample(s). Backups hold no sound recordings: \"Replace all\" also deletes recordings of cries that are not in this file.":
      "Backup mein {profiles} bachay aur {samples} rone hain. Backup mein awaz ki recording nahi hoti: \"Sab badal den\" se un rone ki recording bhi mit jayegi jo is file mein nahi.",
    "Imported {profiles} profile(s) and {samples} cry sample(s)": "{profiles} bachay aur {samples} rone aa gaye",
    "Imported {profiles} profile(s) and {samples} cry sample(s). {skipped} damaged entries were skipped.": "{profiles} bachay aur {samples} rone aa gaye. {skipped} kharab entries chhor di gayin.",
    "Import failed: {error}": "Backup wapas nahi aa saka: {error}",
    "Could not read backup file: {error}": "Backup file nahi khul saki: {error}",
    "Invalid backup format.": "Yeh CryPattern ka backup nahi.",
    "JSON backup exported (raw audio excluded)": "Backup ban gaya (awaz ki recording shamil nahi)",
    "Export failed: {error}": "Backup nahi ban saka: {error}",
    "Learned as {label} for {name}": "{name}: {label} ke taur par seekh liya",
    "Failed to save cry sample: {error}": "Save nahi ho saka: {error}",
    "Delete this cry entry and retrain the active baby's model?": "Yeh rona mita den? App ise bhool jayegi.",
    "Sample deleted and model updated": "Mita diya gaya",
    "Updated label to {name}": "Wajah badal di: {name}",
    "Saved profile: {name}": "Save ho gaya: {name}",
    "Could not save baby profile.": "Profile save nahi ho saka.",
    "Switched to {name}": "Ab {name} chuna hua hai",
    "Delete profile '{name}' and all learned cry samples for this baby? This cannot be undone.": "'{name}' ka profile aur is ke sab rone mita den? Yeh wapas nahi aayenge.",
    "Deleted profile: {name}": "Mita diya: {name}",
    "Permanently delete ALL baby profiles, cry logs, learned models, and settings from this device?": "Is phone se SAB bachay, rone aur settings hamesha ke liye mita den?",
    "Type DELETE to confirm wiping all CryPattern data:": "Sab mitane ke liye DELETE likhen:",
    "Wipe cancelled": "Nahi mitaya",
    "All local CryPattern data wiped": "Sara data mita diya gaya",
    "Could not save sensitivity setting": "Setting save nahi ho saki",
    "Raw audio saving ON": "Awaz save karna chalu",
    "Raw audio saving OFF": "Awaz save karna band",
    "Could not open local browser storage (IndexedDB). Please disable strict private browsing or update your browser.":
      "Browser ki storage nahi khul saki. Private browsing band karen ya browser update karen."
  };

  let language = "en";
  const staticTexts = [];

  function t(text, values) {
    const template = (language === "ur" && ROMAN_URDU[text]) || text;
    return template.replace(/\{(\w+)\}/g, (whole, key) =>
      values && values[key] !== undefined ? String(values[key]) : whole
    );
  }

  function squeeze(text) {
    return text.replace(/\s+/g, " ").trim();
  }

  // Remembers the English text written in index.html. Call once, before the app changes the page.
  function collectStaticTexts(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (squeeze(node.data) && !/^(SCRIPT|STYLE|CODE)$/.test(node.parentElement.tagName)) {
        staticTexts.push({ english: node.data, shown: node.data, get: () => node.data, set: (v) => (node.data = v) });
      }
    }
    for (const attr of ["placeholder", "aria-label"]) {
      for (const el of root.querySelectorAll("[" + attr + "]")) {
        const value = el.getAttribute(attr);
        staticTexts.push({
          english: value,
          shown: value,
          get: () => el.getAttribute(attr),
          set: (v) => el.setAttribute(attr, v)
        });
      }
    }
  }

  function setLanguage(next) {
    language = next === "ur" ? "ur" : "en";
    document.documentElement.lang = language === "ur" ? "ur-Latn" : "en";
    for (const item of staticTexts) {
      // Skip anything the app has since replaced with live text of its own.
      if (item.get() !== item.shown) {
        continue;
      }
      const key = squeeze(item.english);
      item.shown = item.english.replace(/^(\s*)[\s\S]*?(\s*)$/, (_, before, after) => before + t(key) + after);
      item.set(item.shown);
    }
  }

  globalScope.CryPatternI18n = {
    t,
    setLanguage,
    collectStaticTexts,
    getLanguage: () => language,
    listUntranslated: () => staticTexts.map((s) => squeeze(s.english)).filter((s) => !ROMAN_URDU[s])
  };
})(typeof window !== "undefined" ? window : globalThis);
