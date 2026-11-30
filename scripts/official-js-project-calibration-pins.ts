// The ID digests were reconciled with the independent official ProjectRunner
// registration for each version. Compiler digests are the locked npm releases;
// reference digests identify the specific built runners used for the replay.
export const JS_PROJECT_CALIBRATION_PINS = {
  "5.9.3": { instances: 634, idsSha256: "698bbd4afcf3690013ca7b483b7e055b8aedbed22f5e36c95801a792d2d86652",
    runnerSha256: "92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca",
    compilerSha256: "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675" },
  "6.0.3": { instances: 632, idsSha256: "93c945d91a31e2f7507adaed43cb747779105014bc10ccfac995ec03677fbdba",
    runnerSha256: "5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1",
    compilerSha256: "569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39" },
} as const;
export type JsProjectCalibrationVersion = keyof typeof JS_PROJECT_CALIBRATION_PINS;
