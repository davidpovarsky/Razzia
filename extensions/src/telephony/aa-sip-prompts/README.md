# A&A SIP phone prompts

Render the static prompts with Python 3 and eSpeak NG. The language defaults to Hebrew. Use `--language en-gb` to render the British English set.

```sh
python3 extensions/src/telephony/aa-sip-prompts/render.py /path/to/new/prompt-directory
```

The directory contains nine WAV files in 8 kHz mono signed 16-bit PCM. Asterisk uses them under the `tadazz/aa` sound prefix. Render on the build or QA host and transfer the reviewed WAVs plus their checksums in the deployment bundle. The gateway plays local files and needs neither the speech engine nor an external API at runtime.

| File      | Purpose                                                                                   |
| --------- | ----------------------------------------------------------------------------------------- |
| `000.wav` | Welcome and enter the six-digit game code                                                 |
| `001.wav` | Original Tadazz pilot join cue from the existing Yemot /9/001.wav, played after admission |
| `002.wav` | Correct verdict                                                                           |
| `003.wav` | Incorrect verdict                                                                         |
| `004.wav` | Neutral response                                                                          |
| `005.wav` | 200 ms of silence                                                                         |
| `006.wav` | Incorrect code or inactive room, with a retry instruction                                 |
| `007.wav` | Answer received                                                                           |
| `008.wav` | Incorrect code or inactive room, without a retry instruction                              |
