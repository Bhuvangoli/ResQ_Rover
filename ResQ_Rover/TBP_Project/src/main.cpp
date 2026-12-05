#include "esp_camera.h"
#include "FS.h"
#include "SD_MMC.h"

// ==========================================
// CAMERA PIN CONFIGURATION
// ==========================================

#define PWDN_GPIO_NUM 32
#define RESET_GPIO_NUM -1
#define XCLK_GPIO_NUM 0
#define SIOD_GPIO_NUM 26
#define SIOC_GPIO_NUM 27

#define Y9_GPIO_NUM 35
#define Y8_GPIO_NUM 34
#define Y7_GPIO_NUM 39
#define Y6_GPIO_NUM 36
#define Y5_GPIO_NUM 21
#define Y4_GPIO_NUM 19
#define Y3_GPIO_NUM 18
#define Y2_GPIO_NUM 5

#define VSYNC_GPIO_NUM 25
#define HREF_GPIO_NUM 23
#define PCLK_GPIO_NUM 22

// ==========================================
// UART CONFIGURATION
// ==========================================

#define UART_RX_PIN 13

HardwareSerial RoverSerial(1);

// ==========================================
// GLOBAL VARIABLES
// ==========================================

int imageCounter = 0;

bool cameraReady = false;
bool sdReady = false;


// ==========================================
// CAMERA INITIALIZATION
// ==========================================

bool initializeCamera() {

    camera_config_t config = {};

    config.ledc_channel = LEDC_CHANNEL_0;
    config.ledc_timer = LEDC_TIMER_0;

    config.pin_d0 = Y2_GPIO_NUM;
    config.pin_d1 = Y3_GPIO_NUM;
    config.pin_d2 = Y4_GPIO_NUM;
    config.pin_d3 = Y5_GPIO_NUM;
    config.pin_d4 = Y6_GPIO_NUM;
    config.pin_d5 = Y7_GPIO_NUM;
    config.pin_d6 = Y8_GPIO_NUM;
    config.pin_d7 = Y9_GPIO_NUM;

    config.pin_xclk = XCLK_GPIO_NUM;
    config.pin_pclk = PCLK_GPIO_NUM;
    config.pin_vsync = VSYNC_GPIO_NUM;
    config.pin_href = HREF_GPIO_NUM;

    config.pin_sccb_sda = SIOD_GPIO_NUM;
    config.pin_sccb_scl = SIOC_GPIO_NUM;

    config.pin_pwdn = PWDN_GPIO_NUM;
    config.pin_reset = RESET_GPIO_NUM;

    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_RGB565;
    config.frame_size = FRAMESIZE_VGA;
    config.jpeg_quality = 15;
    config.fb_count = 1;
    config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;

    Serial.println("Initializing camera...");

    esp_err_t err = esp_camera_init(&config);

    if (err != ESP_OK) {
        Serial.printf("Camera initialization failed: 0x%x\n", err);
        return false;
    }

    Serial.println("Camera initialized successfully!");

    return true;
}


// ==========================================
// SD CARD INITIALIZATION
// ==========================================

bool initializeSDCard() {

    Serial.println("Initializing SD Card...");

    if (!SD_MMC.begin("/sdcard", true, false)) {
        Serial.println("SD Card Mount Failed!");
        return false;
    }

    uint8_t cardType = SD_MMC.cardType();

    if (cardType == CARD_NONE) {
        Serial.println("No SD Card detected!");
        return false;
    }

    uint64_t cardSize = SD_MMC.cardSize() / (1024 * 1024);

    Serial.println("SD Card initialized!");

    Serial.printf("Card Size: %llu MB\n", cardSize);

    return true;
}


// ==========================================
// IMAGE STORAGE
// ==========================================

void captureAndSaveImage() {

    if (!cameraReady || !sdReady) {
        Serial.println("Hardware not ready!");
        return;
    }

    camera_fb_t *fb = esp_camera_fb_get();

    if (fb == NULL) {
        Serial.println("CAPTURE FAILED!");
        return;
    }

    char path[32];

    do {
        imageCounter++;

        snprintf(
            path,
            sizeof(path),
            "/IMG_%04d.rgb565",
            imageCounter
        );

    } while (SD_MMC.exists(path));

    File file = SD_MMC.open(path, FILE_WRITE);

    if (!file) {

        Serial.println("Failed to create image file!");

        esp_camera_fb_return(fb);
        return;
    }

    size_t written = file.write(fb->buf, fb->len);

    file.close();

    if (written == fb->len) {

        Serial.println("IMAGE SAVED SUCCESSFULLY!");

        Serial.printf("Filename: %s\n", path);

        Serial.printf("Bytes Written: %u\n", written);

    } else {

        Serial.println("IMAGE WRITE FAILED!");
    }

    esp_camera_fb_return(fb);
}


// ==========================================
// SETUP
// ==========================================

void setup() {

    Serial.begin(115200);

    RoverSerial.begin(
        115200,
        SERIAL_8N1,
        UART_RX_PIN,
        -1
    );

    delay(2000);

    Serial.println("\nRESQ ROVER CAMERA CONTROLLER");

    Serial.printf(
        "PSRAM: %s\n",
        psramFound() ? "YES" : "NO"
    );

    cameraReady = initializeCamera();

    if (!cameraReady) {
        return;
    }

    sdReady = initializeSDCard();

    if (!sdReady) {
        return;
    }

    Serial.println("SYSTEM READY. WAITING FOR COMMANDS...");
}


// ==========================================
// MAIN LOOP
// ==========================================

void loop() {

    if (!cameraReady || !sdReady) {
        delay(1000);
        return;
    }

    if (RoverSerial.available()) {

        String command = RoverSerial.readStringUntil('\n');

        command.trim();

        Serial.print("Received command: ");
        Serial.println(command);

        if (command == "CAPTURE") {
            captureAndSaveImage();
        }
    }
}