
import { Component, OnInit, HostListener, ElementRef, viewChild, AfterViewInit, signal, afterRenderEffect, viewChildren } from '@angular/core';
import { GameController } from './core/game-controller';
import { InputSystem } from './input/input-system';
import { CanvasRenderer } from './rendering/canvas-renderer';
import { AppState } from './config/enum';
import { ScoreRepository } from './repository/score-repository';
import { ScoreRecord } from './models/score-records';
import { SoundManager } from './audio/sound-manager';


@Component({
    imports: [],
    selector: 'app-root',
    styleUrl: './app.css',
    templateUrl: './app.html',
})
export class App implements OnInit, AfterViewInit {

    private inputSystem!: InputSystem;
    private controller!: GameController;
    private renderer!: CanvasRenderer;
    private nextPieceRenderer!: CanvasRenderer;
    private animationFrameId: number | null = null;

    // Reference to the initial menu button for keyboard navigation.
    // The main menu button may not exist when the menu is hidden.
    private readonly startGameButton = viewChild<ElementRef<HTMLButtonElement>>('startGameButton');
    private readonly menuButtons = viewChildren<ElementRef<HTMLButtonElement>>('menuButton');
    private readonly gameCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('gameCanvas');
    private readonly nextPieceCanvas  = viewChild.required<ElementRef<HTMLCanvasElement>>('nextPieceCanvas');
    private readonly scoreRepository = new ScoreRepository();
    private readonly soundManager = new SoundManager();
    
    // Indicates whether the completed game qualifies for the ranking
    protected readonly hasHighScore = signal(false);
    protected readonly score = signal(0);
    protected readonly level = signal(1);
    protected readonly lines = signal(0);
    protected readonly pieces = signal(0);
    protected readonly gameState = signal<AppState>(AppState.MAIN_MENU)
    protected readonly playerInitials = signal('');
    protected readonly records = signal<ScoreRecord[]>([]);
    protected readonly activePieceColor = signal<string>('#00C8FF');
    protected readonly selectedInitialsIndex = signal(0); // Tracks the currently selected initial during high score entry.
    /*
    viewChild.required(): busca el elemento identificado mediante #gameCanvas en la plantilla y establece que debe existir.
    ElementRef: proporciona acceso al elemento HTML real.
    HTMLCanvasElement: especifica que ese elemento es un Canvas.
    private readonly: restringe el acceso a la propiedad y evita reasignarla.
    */

    constructor() {
        // Restore keyboard focus whenever the main menu button appears.
        afterRenderEffect({
            write: () => {
                this.menuButtons()[0]?.nativeElement.focus();
            }
        });
    }

    ngOnInit(): void {

        this.controller = new GameController(
            (score:  number)   => this.score    .set (score), 
            (level:  number)   => this.level    .set (level),
            (lines:  number)   => this.lines    .set (lines),            
            (pieces: number)   => {
                this.pieces.set(pieces);
                // Update the board lighting with the active piece color
                const activePiece = this.controller.getSession().activePieces[0];
                if (activePiece) { this.activePieceColor.set(activePiece.color)};
            },
            (state:  AppState) => this.handleStateChanged(state),
            () => this.soundManager.play('rotate'),
            () => this.soundManager.play('drop'),
            () => this.soundManager.play('move'),
            () => this.soundManager.play('line'),
            () => this.soundManager.play('soft')
        );
        this.inputSystem = new InputSystem(this.controller);

        const session = this.controller.getSession();

        // SOUNDS
        this.soundManager.load('start', 'sounds/start.wav');
        this.soundManager.load('victory', 'sounds/victory.mp3');
        this.soundManager.load('game-over', 'sounds/game_over.wav');
        this.soundManager.load('pause', 'sounds/pause.wav');
        this.soundManager.load('rotate', 'sounds/rotate.wav');
        this.soundManager.load('drop', 'sounds/drop.wav');
        this.soundManager.load('move', 'sounds/move.wav');
        this.soundManager.load('line', 'sounds/line.wav');
        this.soundManager.load('navigate', 'sounds/navigate.wav');
        this.soundManager.load('soft', 'sounds/soft.wav');


        console.log('Game state: ', session.state);
        console.log('Active pieces: ', session.activePieces);
    }

    ngAfterViewInit(): void {
        const canvas = this.gameCanvas().nativeElement; // Obtiene la referencia que proporciona Angular. // .nativeElement accede al elemento <canvas> real.
        const context = canvas.getContext('2d'); // Solicita el contexto gráfico bidimensional.

        if (!context) { throw new Error('Unable to initialize Canvas 2D context!.'); }

        this.renderer = new CanvasRenderer(context); // Creamos el objeto encargado de dibujar y le entregamos el contexto gráfico.
         
        // Set the initial keyboard focus on the main menu. Focus the initial menu button when it exists.
        // this.startGameButton()?.nativeElement.focus();

        // Initialize an independent rendering context for the next-piece preview
        const nextCanvas = this.nextPieceCanvas().nativeElement;
        const nextContext = nextCanvas.getContext('2d');
        if (!nextContext) { throw new Error('Unable to initialize next-piece Canvas 2D context.')};

        this.nextPieceRenderer = new CanvasRenderer(nextContext);

        this.renderLoop();    
    }

    ngOnDestroy(): void {
        if (this.animationFrameId !== null) { 
            cancelAnimationFrame(this.animationFrameId);
            this.animationFrameId = null;
        }
    }

    @HostListener('window:keyup', ['$event'])
    public onKeyUp(event: KeyboardEvent): void{
        this.inputSystem.handleKeyUp(event);
    }

    @HostListener('window:keydown', ['$event'])
    public onKeyDown(event: KeyboardEvent): void {
        // Handle the initials score when its isHighScore
        if (this.hasHighScore() && (event.code === 'ArrowLeft' || event.code === 'ArrowRight')) {
            event.preventDefault();

            // Determine the directin of horizontal navigation
            const direction = event.code === 'ArrowRight' ? 1 : -1;

            // Move the selection circularly between the three initials.
            const nextIndex = (this.selectedInitialsIndex() + direction + 3) % 3;

            this.selectedInitialsIndex.set(nextIndex);
            return;
        }

        if (this.hasHighScore() && (event.code === 'ArrowUp' || event.code === 'ArrowDown')) {

            event.preventDefault();

            // Determine the directiosn of the letter change
            const direction: -1 | 1 = event.code === 'ArrowUp' ? 1 : -1;

            // Change the currently selected initial
            this.changeInitial(this.selectedInitialsIndex(), direction);
            return;
        }


        // HAndle keyboard navigation only in the main menu.
        if ((this.gameState() === AppState.MAIN_MENU ||
            this.gameState() === AppState.PAUSED || 
            this.gameState() === AppState.GAME_OVER) &&
            (event.code === 'ArrowUp' || event.code === 'ArrowDown')) {
                event.preventDefault();

                const buttons = this.menuButtons();

                if (buttons.length === 0) { return; }

                // Find the button that currently has keyboard focus
                const focusedIndex = buttons.findIndex (
                    button => button.nativeElement === document.activeElement
                );

                const direction = event.code === 'ArrowDown' ? 1 : -1;

                // Wrap around when reaching either end of the menu.
                const nextIndex = (focusedIndex + direction + buttons.length) % buttons.length;

                buttons[nextIndex].nativeElement.focus();
                // Play the navigation sound only when th selected button changes
                if (nextIndex !== focusedIndex) { this.soundManager.play('navigate'); }

                return;
            }
        this.inputSystem.handleKeyDown(event);
    }

    @HostListener('window:blur')
    public onWindowBlur(): void { 
        this.inputSystem.reset();
        this.controller.pauseGame();
    }

    //////////////////////////////////////////////////////////////////

    private renderLoop(): void {
        const session = this.controller.getSession();

        // Render th board and the upcoming piece using sepsarate camvas contexts.
        this.renderer.render(session);
        this.nextPieceRenderer.renderNextPiece(session.nextPiece);

        // Schedule a single rendering cycle for the next animation frame
        this.animationFrameId = requestAnimationFrame(() => {
            this.renderLoop();
        });
    }

    protected get isPaused(): boolean { return this.gameState() === AppState.PAUSED; }

    protected get isMainMenu(): boolean { return this.gameState() === AppState.MAIN_MENU; }

    protected get isGameOver(): boolean { return this.gameState() === AppState.GAME_OVER; }

    protected get isVictory(): boolean { return this.gameState() === AppState.VICTORY; }

    protected get isRecords(): boolean { return this.gameState() === AppState.RECORDS; }

    protected returnToMainMenu(): void { this.controller.returnToMainMenu(); }

    protected startGame(): void {
        this.controller.startGame(); 
        this.soundManager.play('start');
    }

    protected resumeGame(): void { 
        this.controller.resumeGame();
    }

    protected openRecords(): void {
        // Retrieve the latest ranking before openin the records screen
        this.records.set(this.scoreRepository.getRecords());
        this.controller.openRecords(); }

    protected restartGame(): void {
        this.inputSystem.reset();
        this.controller.startGame();
    }

    protected endGame(): void {
        this.inputSystem.reset();
        this.controller.endGame();
    }

    protected handleStateChanged(state: AppState): void {
        
        // Preserve the previous state before updating it
        const previousState = this.gameState();
        this.gameState.set(state);

        // Stop victory music when leaving the victory screen
        if (previousState === AppState.VICTORY && state !== AppState.VICTORY) {
            this.soundManager.stop('victory');
        }

        // Only completed games qualify for the ranking
        if (state === AppState.GAME_OVER || state === AppState.VICTORY) {
            const session = this.controller.getSession();
            // Clear the initials for each compelted 
            this.playerInitials.set('AAA');
            this.hasHighScore.set(this.scoreRepository.isHighScore(session.score));
        } else {
            this.hasHighScore.set(false);
        }

        // Manage sounds

        switch(state) {
            case AppState.VICTORY:
                this.soundManager.play('victory');
                break;
            case AppState.GAME_OVER:
                this.soundManager.play('game-over');
                break;
            case AppState.PAUSED:
                this.soundManager.play('pause');
                break;
            case AppState.PLAYING:
                if (previousState === AppState.PAUSED) {
                this.soundManager.play('pause');
                }
                break;
        }
    }

    protected saveRecord(): void {
        if (!this.hasHighScore()) { return; }

        const initials = this.playerInitials();
        const session = this.controller.getSession();

        // Validate player initials
        if (!/^[A-Z]{3}$/.test(initials)) { return; }

        // Ensure that the game has finished
        if (
            session.state !== AppState.GAME_OVER &&
            session.state !== AppState.VICTORY            
        ) { 
            return;
        }

        const record: ScoreRecord = {
            initials: initials,
            score: session.score,
            level: session.level,
            lines: session.lines,
            pieces: session.piecesSpawned,
            result: session.state
        };

        if (this.scoreRepository.addRecord(record)) {
           // this.scoreRepository.savePlayerInitials(initials);
            this.returnToMainMenu();
        }
    }

    public changeInitial(index: number, direction: -1 | 1): void {
        const initials = this.playerInitials().split('');
        const currentLetter = initials[index].charCodeAt(0) - 65;
        const nextLetter = (currentLetter + direction + 26) % 26;
        initials[index] = String.fromCharCode(nextLetter + 65);
        this.playerInitials.set(initials.join(''));
    }

}
