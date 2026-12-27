# Third-party notices

| Part | Files | Source | Licence |
|---|---|---|---|
| MediaPipe Tasks Vision 0.10.35 | `vendor/mediapipe/vision_bundle.mjs`, `vendor/mediapipe/wasm/` | https://github.com/google-ai-edge/mediapipe (npm `@mediapipe/tasks-vision`), Google LLC | Apache-2.0, `vendor/mediapipe/LICENSE` |
| Face Landmarker model | `vendor/mediapipe/face_landmarker.task` | https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task, Google LLC | Apache-2.0 |
| Cry Matcher engine | `vendor/cry-matcher/engine.js` | https://github.com/prPMDev/cry-matcher, commit ff29c79 | MIT, `vendor/cry-matcher/LICENSE` |
| YAMNet weights (converted by Cry Matcher) | `vendor/cry-matcher/yamnet-weights.js` | TensorFlow Models, Google LLC | Apache-2.0, `vendor/cry-matcher/LICENSE-Apache-2.0.txt` |
| TensorFlow.js 4.22.0 | `vendor/cry-matcher/tf.min.js` | npm `@tensorflow/tfjs`, Google LLC | Apache-2.0 |

All files are unmodified. MediaPipe is held at 0.10.35 on purpose: 1.x versions send usage metrics to Google.
