#!/bin/sh
set -eu
export UBSAN_OPTIONS=halt_on_error=1
cd "$(dirname "$0")/.."
mkdir -p build/native-tests
compiler="${CC:-cc}"
# UBSan is supported on both macOS and Linux. CI also runs ASan on Linux.
sanitize="${NATIVE_SANITIZERS:-undefined}"
"$compiler" -std=c11 -Wall -Wextra -Werror -fsanitize="$sanitize" -Ifirmware-c \
  firmware-c/profile.c tests/native/test_profile.c -lm -o build/native-tests/test-profile
"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DCJSON_NESTING_LIMIT=8 -fsanitize="$sanitize" \
  -Ifirmware-c -Itests/native tests/native/test_protocol.c firmware-c/profile.c \
  firmware-c/vendor/cJSON.c firmware-c/stall_estimator.c -lm -o build/native-tests/test-protocol
"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -fsanitize="$sanitize" \
  -Ifirmware-c -Itests/native tests/native/test_settings.c -lm -o build/native-tests/test-settings
build/native-tests/test-profile
build/native-tests/test-protocol
build/native-tests/test-settings
"$compiler" -std=c11 -Wall -Wextra -Werror -fsanitize="$sanitize" -Ifirmware-c \
  firmware-c/current_stats.c tests/native/test_current.c -o build/native-tests/test-current
build/native-tests/test-current

"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -fsanitize="$sanitize" \
  -Itests/native/nema8 tests/native/test_nema8_protocol.c -o build/native-tests/test-nema8-protocol
build/native-tests/test-nema8-protocol

for driver in DRV8452 DRV8462; do
  "$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DCJSON_NESTING_LIMIT=8 "-DMOTOR_BOARD_${driver}=1" -DNEMA23_HOST_TEST=1 -fsanitize="$sanitize" \
    -Ifirmware-c -Itests/native tests/native/test_nema23.c firmware-c/nema23.c firmware-c/profile.c firmware-c/vendor/cJSON.c -lm -o "build/native-tests/test-nema23-$driver"
  "build/native-tests/test-nema23-$driver"
done

"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DCJSON_NESTING_LIMIT=8 -DMOTOR_BOARD_DRV8847=1 -fsanitize="$sanitize" \
  -Ifirmware-c -Itests/native tests/native/test_drv8847_protocol.c firmware-c/profile.c firmware-c/vendor/cJSON.c -lm -o build/native-tests/test-drv8847-protocol
build/native-tests/test-drv8847-protocol build/native-tests/drv8847-telemetry.json
"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DMOTOR_BOARD_DRV8847=1 -fsanitize="$sanitize" \
  -Ifirmware-c -Itests/native tests/native/test_drv8847_motor.c firmware-c/profile.c -lm -o build/native-tests/test-drv8847-motor
build/native-tests/test-drv8847-motor

"$compiler" -std=c11 -Wall -Wextra -Werror -fsanitize="$sanitize" -Ifirmware-c tests/native/test_stall_estimator.c firmware-c/stall_estimator.c -lm -o build/native-tests/test-stall-estimator
build/native-tests/test-stall-estimator
"$compiler" -std=c11 -Wall -Wextra -Werror -fsanitize="$sanitize" -Ifirmware-c \
  tests/native/test_stall_response.c -o build/native-tests/test-stall-response
build/native-tests/test-stall-response
"$compiler" -std=c11 -Wall -Wextra -Werror -fsanitize="$sanitize" -Ifirmware-c tests/native/test_travel_limits.c -o build/native-tests/test-travel-limits
build/native-tests/test-travel-limits
"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DCJSON_NESTING_LIMIT=8 -fsanitize="$sanitize" -Ifirmware-c -Itests/native tests/native/test_homing.c firmware-c/profile.c firmware-c/vendor/cJSON.c firmware-c/stall_estimator.c -lm -o build/native-tests/test-homing
build/native-tests/test-homing

"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DCJSON_NESTING_LIMIT=8 -DMOTOR_BOARD_A4988=1 -fsanitize="$sanitize" \
  -Ifirmware-c -Itests/native tests/native/test_nema14_protocol.c firmware-c/profile.c firmware-c/vendor/cJSON.c -lm -o build/native-tests/test-nema14-protocol
build/native-tests/test-nema14-protocol build/native-tests/nema14-telemetry.json

"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DCJSON_NESTING_LIMIT=8 -DMOTOR_BOARD_A4988=1 -DMOTOR_BOARD_A4988_V2=1 -fsanitize="$sanitize" \
  -Ifirmware-c -Itests/native tests/native/test_nema14_protocol.c firmware-c/profile.c firmware-c/vendor/cJSON.c -lm -o build/native-tests/test-nema14-v2
build/native-tests/test-nema14-v2

# A 1.8-degree motor must report 200 full steps per revolution on the same PCB.
"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DCJSON_NESTING_LIMIT=8 -DMOTOR_BOARD_A4988=1 -DFULL_STEPS_PER_REVOLUTION=200 -fsanitize="$sanitize" \
  -Ifirmware-c -Itests/native tests/native/test_nema14_protocol.c firmware-c/profile.c firmware-c/vendor/cJSON.c -lm -o build/native-tests/test-nema14-200
build/native-tests/test-nema14-200

"$compiler" -std=c11 -Wall -Wextra -Werror -fsanitize="$sanitize" tests/native/test_bldc_policy.c -o build/native-tests/test-bldc-policy
build/native-tests/test-bldc-policy

"$compiler" -std=c11 -Wall -Wextra -Werror -DCJSON_NESTING_LIMIT=4 -fsanitize="$sanitize" -Ifirmware-c/vendor tests/native/test_bldc_current_limits.c firmware-c/bldc/current_limits.c firmware-c/vendor/cJSON.c -lm -o build/native-tests/test-bldc-current-limits
build/native-tests/test-bldc-current-limits

"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -DCJSON_NESTING_LIMIT=8 -fsanitize="$sanitize" \
  -Ifirmware-c -Itests/native tests/native/test_pd_sense.c firmware-c/profile.c \
  firmware-c/vendor/cJSON.c firmware-c/stall_estimator.c -lm -o build/native-tests/test-pd-sense
build/native-tests/test-pd-sense
"$compiler" -std=c11 -Wall -Wextra -Werror -fsanitize="$sanitize" tests/native/test_bldc_dial.c -o build/native-tests/test-bldc-dial
build/native-tests/test-bldc-dial

"$compiler" -std=c11 -Wall -Wextra -Werror -Wno-unused-parameter -fsanitize="$sanitize" \
  -Ifirmware-c/nema17-ss8812t/tests firmware-c/nema17-ss8812t/tests/test.c -o build/native-tests/test-ss8812t
build/native-tests/test-ss8812t
