# McCord Money emergency recovery candidate
5.0.1 recovery candidate uses the 4.5.2 interface while retaining versioned app updates and the original app identity. Shared writes are blocked because the legacy calculation engine is not compatible with all 5.0.0 data. Do not use its forecasts for financial decisions. This candidate is not a planned production release.
  
Static release check: `node tools/release.mjs --check`.
  
Before any deployment: test an upgrade from 5.0.0 to this candidate on a synthetic Firebase database and verify that shared changes are blocked, exports work, the worker activates and the schema is preserved. Test on an iPhone. Never restore household records solely because the app version is being rolled back.
