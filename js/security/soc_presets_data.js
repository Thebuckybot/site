// Presets of the SOC rule builder (design doc section 7). DATA ONLY, no code: every preset starts as log_only and
// nothing pings anyone. B6 can export this object as it is. The numbers are starting values, not measurements.
// (A .js module and not a .json fetch: the page CSP only allows connections to the API.)
export const PRESET_DATA = {
 "version": 1,
 "note": "Presets of the SOC rule builder (design doc section 7). Data only: every rule starts as log_only, nothing pings anyone. B6 can export these as they are. The numbers are starting values, not measurements.",
 "presets": [
  {
   "id": "P1",
   "name": "Scam text in images",
   "what": "Reads the text in a picture and looks for scam phrases, from a young account or with a link.",
   "tune": "Check the phrases and the account age for your server.",
   "event_type": "message_create",
   "severity": 2,
   "conditions": {
    "operator": "AND",
    "conditions": [
     {
      "type": "image_text_matches",
      "ignore_case": true,
      "normalize": true,
      "pattern": "free\\s+nitro|nitro\\s+gift|airdrop|claim\\s+your|steam\\s+gift|(crypto|usdt|btc).{0,20}(giveaway|double)"
     },
     {
      "operator": "OR",
      "conditions": [
       {
        "type": "account_age_less_than",
        "days": 14
       },
       {
        "type": "contains_link"
       }
      ]
     }
    ]
   },
   "actions": [
    {
     "action": "delete_message"
    },
    {
     "action": "timeout_user",
     "duration_seconds": 600
    },
    {
     "action": "notify_owner",
     "title": "Possible scam image",
     "message": "A picture with scam wording was posted."
    }
   ],
   "run_state": "log_only"
  },
  {
   "id": "P2",
   "name": "QR code to an unknown site",
   "what": "A QR code in a picture that points to a site that is not on your list, from a recent account.",
   "tune": "Put the sites you trust in the domain list.",
   "event_type": "message_create",
   "severity": 2,
   "conditions": {
    "operator": "AND",
    "conditions": [
     {
      "type": "image_qr_domain",
      "mode": "not_in",
      "domains": [
       "discord.com",
       "discord.gg",
       "youtube.com"
      ]
     },
     {
      "type": "account_age_less_than",
      "days": 30
     }
    ]
   },
   "actions": [
    {
     "action": "delete_message"
    },
    {
     "action": "notify_owner",
     "title": "QR code",
     "message": "A new account posted a QR code to an unlisted site."
    }
   ],
   "run_state": "log_only"
  },
  {
   "id": "P3",
   "name": "Known scam picture",
   "what": "A picture that looks like a scam picture Bucky already knows.",
   "tune": "The distance decides how alike a picture must be.",
   "event_type": "message_create",
   "severity": 3,
   "conditions": {
    "operator": "AND",
    "conditions": [
     {
      "type": "image_matches_known",
      "list": "bucky-scams",
      "max_distance": 6
     }
    ]
   },
   "actions": [
    {
     "action": "delete_message"
    },
    {
     "action": "timeout_user",
     "duration_seconds": 3600
    },
    {
     "action": "notify_owner",
     "title": "Known scam picture",
     "message": "A picture on the known-scam list was posted."
    }
   ],
   "run_state": "log_only"
  },
  {
   "id": "P4",
   "name": "Phishing from a new account",
   "what": "A link, from a very new account or with words like free nitro, steam gift or airdrop.",
   "tune": "Adjust the account age and the words.",
   "event_type": "message_create",
   "severity": 2,
   "conditions": {
    "operator": "AND",
    "conditions": [
     {
      "type": "contains_link"
     },
     {
      "operator": "OR",
      "conditions": [
       {
        "type": "account_age_less_than",
        "days": 3
       },
       {
        "type": "content_contains",
        "keywords": [
         "free nitro",
         "steam gift",
         "airdrop",
         "gift card"
        ]
       }
      ]
     }
    ]
   },
   "actions": [
    {
     "action": "delete_message"
    },
    {
     "action": "notify_owner",
     "title": "Possible phishing",
     "message": "A risky message with a link was posted."
    }
   ],
   "run_state": "log_only"
  },
  {
   "id": "P5",
   "name": "Mass mention",
   "what": "A message with 8 or more mentions.",
   "tune": "Lower the number for a stricter server.",
   "event_type": "message_create",
   "severity": 2,
   "conditions": {
    "operator": "AND",
    "conditions": [
     {
      "type": "mentions_greater_equal",
      "count": 8
     }
    ]
   },
   "actions": [
    {
     "action": "delete_message"
    },
    {
     "action": "timeout_user",
     "duration_seconds": 600
    }
   ],
   "run_state": "log_only"
  },
  {
   "id": "P6",
   "name": "Message flood",
   "what": "6 messages in 5 seconds from one user.",
   "tune": "Busy channels may need a higher number.",
   "event_type": "message_create",
   "severity": 1,
   "conditions": {
    "operator": "AND",
    "conditions": [
     {
      "type": "rate_limit",
      "scope": "user",
      "limit": 6,
      "seconds": 5
     }
    ]
   },
   "actions": [
    {
     "action": "timeout_user",
     "duration_seconds": 300
    }
   ],
   "run_state": "log_only"
  },
  {
   "id": "P7",
   "name": "Copy-paste spam",
   "what": "The same message 3 times in 15 seconds.",
   "tune": "Raise the number if members repeat short answers.",
   "event_type": "message_create",
   "severity": 1,
   "conditions": {
    "operator": "AND",
    "conditions": [
     {
      "type": "duplicate_message",
      "limit": 3,
      "seconds": 15
     }
    ]
   },
   "actions": [
    {
     "action": "delete_message"
    }
   ],
   "run_state": "log_only"
  },
  {
   "id": "P8",
   "name": "Raid wave",
   "what": "8 new members within 10 seconds, with a young account.",
   "tune": "Check the numbers against how fast your server really grows.",
   "event_type": "member_join",
   "severity": 3,
   "conditions": {
    "operator": "AND",
    "conditions": [
     {
      "type": "rate_limit",
      "scope": "guild",
      "limit": 8,
      "seconds": 10
     },
     {
      "type": "account_age_less_than",
      "days": 7
     }
    ]
   },
   "actions": [
    {
     "action": "increase_risk_score",
     "amount": 5
    },
    {
     "action": "notify_owner",
     "title": "Possible raid",
     "message": "Many new accounts joined within seconds."
    }
   ],
   "run_state": "log_only"
  }
 ]
};
