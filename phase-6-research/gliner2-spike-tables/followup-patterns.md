# Pattern-stage findings against the plants

The app's own pattern recognizer, validators and resolver, run in Node over each document's page text with the universal, us, in and finance packs (`node tools/ner-spike/patterns/run.mjs`, then `uv run python patterns/score.py <document ids>`).

## The first set (106 documents)

```
106 documents
type                   planted  found  exact  false  false finds fall on
us-ssn                      90      6      6      0  
us-ein                      27     24     24      4  us-ssn 2; reference-number 2
us-ptin                      6      4      4      0  
us-routing-number           14      8      8      0  
us-bank-account             29      4      4      2  reference-number 2
us-passport                  0      0      0      0  
us-drivers-license           0      0      0      0  
in-pan                     103    103    103      0  
in-tan                      44     44     44      0  
in-gstin                    15     15     15      0  
in-aadhaar                  15     13     13      0  
in-ifsc                     12     12     12      0  
in-bank-account             24     20     20      4  us-bank-account 4
in-upi-id                  109    109    109      0  
in-uan                       4      4      4      0  
in-passport                  0      0      0      0  
in-driving-licence           0      0      0      0  
email                       56     56     56      0  
phone                       94     52     52      0  
date-of-birth               61     14     14     12  nothing planted 12
payment-card                 0      0      0      1  reference-number 1
cusip                        0      0      0      2  us-ptin 2
```

## The six follow-up documents

```
6 documents
type                   planted  found  exact  false  false finds fall on
us-ssn                       8      8      8      0  
us-ein                       0      0      0      0  
us-ptin                      2      2      2      0  
us-routing-number            0      0      0      0  
us-bank-account              0      0      0      0  
us-passport                 12     12     12      0  
us-drivers-license          16     16     16      8  date 8
in-pan                      10     10     10      0  
in-tan                       0      0      0      0  
in-gstin                     0      0      0      0  
in-aadhaar                   8      8      8      0  
in-ifsc                      0      0      0      0  
in-bank-account              0      0      0      0  
in-upi-id                    0      0      0      0  
in-uan                       0      0      0      0  
in-passport                 16     16     16      0  
in-driving-licence          16     16     16      0  
email                       12     12     12      0  
phone                       12     12     12      0  
date-of-birth               12     12     12      0  
payment-card                 0      0      0      0  
```
