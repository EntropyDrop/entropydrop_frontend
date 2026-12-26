// The sign of the attention angle chooses the first listening ear.
// Expressions use the original 6×5 face regardless of gait or coat.
function character(tempo, attention, wag) {
  return { tempo, attention, wag };
}

export const DOG_CHARACTERS = {
  corgi:       character(1.08, .095,1.24),
  bulldog:     character(.82,-.053, .73),
  dalmatian:   character(1.06,-.079, .96),
  shepherd:    character(.94, .057, .79),
  shiba:       character(1.02,-.111, .91),
  husky:       character(1.04, .083,1.03),
  pug:         character(.91, .116, .88),
  retriever:   character(.96,-.092,1.16),
  poodle:      character(1.10, .121,1.11),
  sighthound:  character(.86,-.074, .81),
  dachshund:   character(1.01, .137,1.12),
  bloodhound:  character(.78,-.062, .76),
  labrador:    character(.95, .087,1.18),
  borderCollie:character(1.13,-.113,1.07),
  beagle:      character(1.08, .129,1.15),
  samoyed:     character(.91, .084, .88),
  pomeranian:  character(1.19,-.127,1.22),
  frenchie:    character(.98, .108, .95),
  chihuahua:   character(1.16, .135,1.06),
  bichon:      character(1.09,-.103,1.13),
  schnauzer:   character(.99, .078, .98),
  rottweiler:  character(.86,-.055, .82),
  aussie:      character(1.12, .115,1.14),
  jackRussell: character(1.18,-.141,1.26),
};
