    const $ = (id) => document.getElementById(id);

    // Header untuk mengenali gambar hasil Encode.
    const MAGIC = new Uint8Array([76, 83, 66, 49]);
    const HEADER_SIZE = 8;

    let encodedDataUrl = null;

    // =========================
    // TAB NAVIGATION
    // =========================

    $("encodeTab").addEventListener("click", () => {
      $("encodeTab").classList.add("active");
      $("decodeTab").classList.remove("active");

      $("encodePanel").classList.remove("hidden");
      $("decodePanel").classList.add("hidden");
    });

    $("decodeTab").addEventListener("click", () => {
      $("decodeTab").classList.add("active");
      $("encodeTab").classList.remove("active");

      $("decodePanel").classList.remove("hidden");
      $("encodePanel").classList.add("hidden");
    });

    // =========================
    // HELPER FUNCTIONS
    // =========================

    function showStatus(id, message, type = "") {
      const el = $(id);

      el.textContent = message;
      el.className = "status";

      if (type) {
        el.classList.add(type);
      }
    }

    function loadImage(file) {
      return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith("image/")) {
          reject(new Error("File yang dipilih bukan gambar."));
          return;
        }

        const url = URL.createObjectURL(file);
        const img = new Image();

        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve(img);
        };

        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Gambar gagal dibaca."));
        };

        img.src = url;
      });
    }

    function imageToCanvas(img) {
      const canvas = document.createElement("canvas");

      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;

      const ctx = canvas.getContext("2d", {
        willReadFrequently: true
      });

      ctx.drawImage(img, 0, 0);

      return {
        canvas,
        ctx,
        imageData: ctx.getImageData(
          0, 0, canvas.width, canvas.height
        )
      };
    }

    function getCapacity(imageData) {
      // Setiap piksel memiliki RGB dan alpha.
      // Kita hanya menggunakan RGB: 3 bit per piksel.
      const totalBits = (imageData.data.length / 4) * 3;

      return Math.floor(totalBits / 8) - HEADER_SIZE;
    }

    // Mengubah pesan menjadi byte UTF-8.
    function createPayload(message) {
      const messageBytes = new TextEncoder().encode(message);

      if (messageBytes.length > 0xFFFFFFFF) {
        throw new Error("Pesan terlalu besar.");
      }

      const payload = new Uint8Array(
        HEADER_SIZE + messageBytes.length
      );

      // 4 byte pertama: identitas format LSB1.
      payload.set(MAGIC, 0);

      // 4 byte berikutnya: panjang pesan.
      new DataView(payload.buffer).setUint32(
        4,
        messageBytes.length,
        false
      );

      // Sisanya: isi pesan.
      payload.set(messageBytes, HEADER_SIZE);

      return payload;
    }

    // Mengambil satu bit dari payload.
    function getBit(bytes, bitIndex) {
      const byteIndex = Math.floor(bitIndex / 8);
      const bitPosition = 7 - (bitIndex % 8);

      return (bytes[byteIndex] >> bitPosition) & 1;
    }

    // =========================
    // ENCODE
    // =========================

    $("encodeFile").addEventListener("change", async () => {
      const file = $("encodeFile").files[0];

      $("encodePreview").classList.add("hidden");
      $("downloadButton").classList.add("hidden");
      $("encodeStatus").classList.add("hidden");

      encodedDataUrl = null;

      if (!file) return;

      try {
        const img = await loadImage(file);
        const { imageData } = imageToCanvas(img);

        const capacity = getCapacity(imageData);

        $("capacity").textContent =
          `Kapasitas pesan: ${capacity.toLocaleString("id-ID")} byte. ` +
          `Kapasitas dihitung menggunakan RGB dan belum termasuk pesan tambahan.`;

        $("originalImage").src = img.src;
      } catch (error) {
        showStatus("encodeStatus", error.message, "error");
      }
    });

    $("encodeButton").addEventListener("click", async () => {
      const file = $("encodeFile").files[0];
      const message = $("secretMessage").value;

      if (!file) {
        showStatus("encodeStatus", "Pilih gambar terlebih dahulu.", "error");
        return;
      }

      if (!message) {
        showStatus("encodeStatus", "Pesan rahasia belum diisi.", "error");
        return;
      }

      try {
        const img = await loadImage(file);
        const { canvas, ctx, imageData } = imageToCanvas(img);

        const payload = createPayload(message);
        const capacity = getCapacity(imageData);

        if (payload.length > capacity) {
          throw new Error(
            `Pesan terlalu besar. Kapasitas gambar sekitar ${capacity} byte.`
          );
        }

        const pixels = imageData.data;

        let bitIndex = 0;
        const totalBits = payload.length * 8;

        for (let i = 0; i < pixels.length && bitIndex < totalBits; i++) {
          // Lewati channel alpha.
          if (i % 4 === 3) continue;

          const bit = getBit(payload, bitIndex);

          // Mengubah LSB tanpa mengubah bit lainnya.
          pixels[i] = (pixels[i] & 254) | bit;

          bitIndex++;
        }

        ctx.putImageData(imageData, 0, 0);

        // PNG lossless menjaga bit LSB yang sudah disisipkan.
        encodedDataUrl = canvas.toDataURL("image/png");

        $("encodedImage").src = encodedDataUrl;
        $("encodePreview").classList.remove("hidden");
        $("downloadButton").classList.remove("hidden");

        showStatus(
          "encodeStatus",
          "Berhasil! Pesan sudah disisipkan ke dalam gambar.",
          "success"
        );

      } catch (error) {
        showStatus("encodeStatus", error.message, "error");
      }
    });

    $("downloadButton").addEventListener("click", () => {
      if (!encodedDataUrl) return;

      const link = document.createElement("a");

      link.href = encodedDataUrl;
      link.download = "gambar-rahasia.png";
      link.click();
    });

    // =========================
    // DECODE
    // =========================

    $("decodeButton").addEventListener("click", async () => {
      const file = $("decodeFile").files[0];

      if (!file) {
        showStatus("decodeStatus", "Pilih gambar terlebih dahulu.", "error");
        return;
      }

      try {
        const img = await loadImage(file);
        const { imageData } = imageToCanvas(img);

        const pixels = imageData.data;
        const totalBits = Math.floor(
          (pixels.length / 4) * 3
        );

        function readByte(startBit) {
          let value = 0;

          for (let i = 0; i < 8; i++) {
            const bitIndex = startBit + i;

            if (bitIndex >= totalBits) {
              throw new Error("Data gambar tidak lengkap.");
            }

            // RGB berada di indeks 0, 1, 2.
            // Alpha pada indeks 3 dilewati.
            const pixelIndex = Math.floor(bitIndex / 3);
            const channel = bitIndex % 3;

            const dataIndex = pixelIndex * 4 + channel;
            const bit = pixels[dataIndex] & 1;

            value = (value << 1) | bit;
          }

          return value;
        }

        // Membaca header 4 byte.
        const magic = new Uint8Array(4);

        for (let i = 0; i < 4; i++) {
          magic[i] = readByte(i * 8);
        }

        const validMagic = MAGIC.every(
          (value, index) => value === magic[index]
        );

        if (!validMagic) {
          throw new Error(
            "Pesan LSB tidak ditemukan. Gunakan gambar hasil Encode website ini."
          );
        }

        // Membaca panjang pesan.
        let messageLength = 0;

        for (let i = 0; i < 4; i++) {
          messageLength =
            messageLength * 256 + readByte((4 + i) * 8);
        }

        const maxLength = Math.floor(totalBits / 8) - HEADER_SIZE;

        if (messageLength > maxLength) {
          throw new Error("Panjang pesan tidak valid.");
        }

        // Mengambil seluruh byte pesan.
        const messageBytes = new Uint8Array(messageLength);

        for (let i = 0; i < messageLength; i++) {
          messageBytes[i] = readByte(
            (HEADER_SIZE + i) * 8
          );
        }

        const message = new TextDecoder("utf-8", {
          fatal: true
        }).decode(messageBytes);

        $("decodedMessage").value = message;

        showStatus(
          "decodeStatus",
          "Berhasil! Pesan tersembunyi berhasil ditemukan.",
          "success"
        );

      } catch (error) {
        $("decodedMessage").value = "";
        showStatus("decodeStatus", error.message, "error");
      }
    });
