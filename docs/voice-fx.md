# Worldizing audio lokal

Jalankan dari root ShortZ. Perintah `fx` hanya membaca audio lokal. Gunakan nama tujuan baru setiap kali merender.

```powershell
pnpm cli fx ch01.mp3 --audition-all --start 0 --duration 20 --out tmp/take-01
pnpm cli fx angin.wav --preset radio-am --out angin-radio.mp3
pnpm cli fx musik.wav --preset stage-ceramah --intensity 0.65 --out konser.mp3
```

Tanpa batas waktu, mode satu preset memproses seluruh file. Audisi mengambil 20 detik pertama secara default. Buka `audition-index.txt` untuk melihat LUFS terintegrasi dan true peak hasil dekode tiap MP3.

Gunakan `--intensity` dari 0 (sumber bersih) sampai 1 (efek penuh, default). Sinyal asli dan hasil efek disetarakan sebelum dicampur. Normalisasi dan pembatasan puncak tetap berlaku pada 0. Angka 1 memakai komposisi internal preset, termasuk suara langsung di ruang akustik.

| Preset audisi | Karakter |
| --- | --- |
| radio-am | Kabinet 320–3.600 Hz, resonansi 860 Hz dan desis radio di kamar 0,32 detik (19% pantulan). |
| stage-ceramah | Horn PA, IR stereo 1,15 detik, 33% pantulan termasuk dinding jauh. |
| cassette-archive | Pita jenuh, wow 0,63 Hz, flutter 6,7 Hz dan desis. |
| gramophone-vinyl | Corong kayu dan letupan halus jarum. |
| majlis-room | Ruang kayu dekat, IR stereo 0,66 detik dan 23% pantulan. |
| phone-intercom | Transmisi 380–3.100 Hz dengan kuantisasi di ruang kecil 0,24 detik (16% pantulan). |

## Mengganti karakter speaker dan ruangan

Pada `radio-am`, `stage-ceramah` dan `phone-intercom`, ShortZ menjumlahkan kanal kiri dan kanan menjadi sumber mono, lalu menjalankan kompresi dan saturasi. Tahap pertama membentuk karakter speaker. Desis atau udara tipis dengan seed tetap masuk sebelum tahap kedua, yaitu konvolusi ruangan stereo. Jalur pantulan melewati low-pass 3,5 kHz. Intensitas 0 melewati kedua tahap dan desis.

```powershell
pnpm cli fx angin.wav --preset radio-am --speaker-ir "IR/radio.wav" --out radio.mp3
pnpm cli fx ch01.mp3 --preset stage-ceramah --ir "IR/aula.wav" --out aula.mp3
pnpm cli fx ch01.mp3 --preset phone-intercom --speaker-ir "IR/interkom.wav" --ir "IR/kamar.wav" --intensity 0.8 --out kamar.mp3
```

- `--speaker-ir` mengganti filter kabinet pada tiga perangkat di atas. Seluruh sinyal perangkat melewati IR. Pada FFmpeg, `afir=dry=1:wet=1` mempertahankan gain masukan tanpa jalur paralel. Nilai `dry=0` membisukan konvolusi.
- `--ir` mengganti IR sintetis pada preset yang memiliki ruangan, termasuk `majlis-room`. Proporsi pantulan mengikuti preset. Pilih IR stereo untuk ruang lebar. IR mono menghasilkan pantulan sama di kedua sisi untuk sumber mono.
- Pada `--audition-all` setiap opsi hanya berlaku untuk preset yang memiliki tahap terkait. Mode satu preset menolak opsi yang tidak sesuai.
- Gunakan WAV RIFF mono/stereo PCM 8/16/24/32-bit atau float 32/64-bit, maksimum 30 detik dan 128 MiB. Kedua IR di-resample ke 48 kHz. ShortZ memakai `irnorm=1` atau `gtype=peak` pada FFmpeg lama, dengan kompensasi energi untuk IR padat.
- Pangkas jeda awal IR speaker sebelum digunakan untuk narasi. Jeda tersebut ikut menunda suara meski panjang file keluaran tetap. Untuk IR ruangan, pertahankan jeda pantulan alami dan pilih rekaman tanpa suara langsung jika tersedia.

Enam preset vokal lama tetap tersedia melalui `--preset` dan `tts --fx-preset`.

| Preset vokal | Yang perlu didengar |
| --- | --- |
| clean-broadcast | Gunakan sebagai acuan artikulasi dan dinamika. |
| intimate-studio | Perhatikan kedekatan suara dan desis huruf s. |
| wise-sage | Bandingkan bobot vokal rendah dan kelembutan nada tinggi. |
| warm-tape | Dengarkan warna mid dan kepadatan suara. |
| stage-intimate | Cek pantulan pada jeda dan kejelasan ujung kalimat. |
| vintage-radio | Coba sebagai aksen dramatik pada penggalan pendek. |

## TTS baru

```powershell
pnpm cli tts --provider gemini-cloud --voice archipelago --text-file naskah.txt --output bab.mp3 --fx-preset wise-sage --keep-clean
```

Perintah TTS dapat menggunakan kredit. Tanpa `--fx-preset`, alur lama tetap berlaku. Dengan FX, Whisper dan penulisan timestamp selesai sebelum pengolahan karakter. `bab.mp3` berisi hasil akhir. Opsi `--keep-clean` menyimpan salinan sebelum FX di `bab-clean.mp3`, termasuk mastering awal bila aktif. `--no-master` hanya melewati mastering awal. Laporan mencatat preset dan pengukuran akhir di `fx`.

## Format dan batasan

- Keluaran CLI fx berupa MP3 stereo 48 kHz 192 kb/s. Radio, gramofon, dan interkom mempersempit bidang stereo. IR ruangan menggunakan pantulan kiri dan kanan berbeda, termasuk pada sumber mono. Sumber asli tidak ditimpa. Encoding MP3 bersifat lossy.
- IR sintetis memakai seed tetap. Jalur pantulan dipotong di akhir audio agar durasi tetap. Gunakan versi FFmpeg yang sama untuk render berulang.
- Target −14 LUFS dengan batas −1,5 dBTP. Koreksi gain memakai PCM float dan limiter dengan kompensasi latensi. Pemeriksaan akhir menolak hasil di luar toleransi atau dengan jumlah sampel berbeda dari PCM sumber 48 kHz. Pilih bagian berisi suara minimal 400 ms.
