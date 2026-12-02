export class SoundManager {

    // Stores audio elements for use
    private readonly sounds = new Map<string, HTMLAudioElement>();

    // Registers an audio file under a unique identifier
    public load(name: string, path: string): void {
        const audio = new Audio(path);
        audio.preload = 'auto';

        this.sounds.set(name, audio);
    }

    // Plays a previously registerd sound from the beginning
    public play(name: string): void {
        const audio = this.sounds.get(name);
        if (!audio) return;

        audio.currentTime = 0;
        
        audio.play().catch(error => { console.warn(`Could not play sound: ${name}`, error); });
    }

    // Stops a registered sound and resets its playback position
    public stop(name: string): void {
        const audio = this.sounds.get(name);
        if (!audio) return;
        audio.pause();
        audio.currentTime = 0;
    }
}

