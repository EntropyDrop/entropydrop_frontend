// Keep the analytics bootstrap lightweight. Tests check these ids against the workshop catalog.
export const petAnalyticsValues: Record<string, readonly string[]> = {
    breed: [
        'corgi', 'bulldog', 'dalmatian', 'shepherd', 'shiba', 'husky', 'pug', 'retriever',
        'poodle', 'sighthound', 'dachshund', 'bloodhound', 'labrador', 'borderCollie', 'beagle',
        'samoyed', 'pomeranian', 'frenchie', 'chihuahua', 'bichon', 'schnauzer', 'rottweiler',
        'aussie', 'jackRussell', 'orange-tabby', 'calico', 'tuxedo', 'siamese', 'ragdoll',
        'british', 'scottish', 'american', 'bengal', 'maine', 'munchkin', 'white-odd',
    ],
    motion: [
        'auto', 'none', 'idle', 'walk', 'run', 'sit', 'sleep', 'pant', 'eat', 'beg', 'hug',
        'shake', 'belly', 'roll', 'happy', 'bow', 'shakeoff', 'tilt', 'bark', 'howl',
        'scratch', 'dig', 'spin', 'sniff', 'playdead', 'sneeze', 'guilty', 'loaf', 'knead',
        'groom', 'stretch', 'listen', 'bat', 'yawn', 'stalk',
    ],
    expression: [
        'auto', 'normal', 'happy', 'grin', 'sparkle', 'love', 'wink', 'teary',
        'angry', 'dizzy', 'shy', 'surprised', 'sleepy', 'smug',
    ],
}
