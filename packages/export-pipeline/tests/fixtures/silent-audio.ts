export function silentWav(durationSeconds: number, sampleRate = 8_000, channels = 1): Buffer {
	if (!Number.isInteger(durationSeconds) || durationSeconds <= 0) {
		throw new Error("Silent audio duration must be a positive integer number of seconds");
	}
	const frameBytes = channels * 2;
	const audio = Buffer.alloc(44 + durationSeconds * sampleRate * frameBytes);
	audio.write("RIFF", 0);
	audio.writeUInt32LE(audio.length - 8, 4);
	audio.write("WAVEfmt ", 8);
	audio.writeUInt32LE(16, 16);
	audio.writeUInt16LE(1, 20);
	audio.writeUInt16LE(channels, 22);
	audio.writeUInt32LE(sampleRate, 24);
	audio.writeUInt32LE(sampleRate * frameBytes, 28);
	audio.writeUInt16LE(frameBytes, 32);
	audio.writeUInt16LE(16, 34);
	audio.write("data", 36);
	audio.writeUInt32LE(audio.length - 44, 40);
	return audio;
}
