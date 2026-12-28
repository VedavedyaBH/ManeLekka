// The ManeLekka mark: a house whose bars sit on a pair of scales. Half takes the colour of the text around it, half the
// app's blue (--logo, else --accent). The same drawing is in public/favicon.svg and public/icon-maskable.svg.
const INK =
    "M511 261 580 319H557V333L511 296 393 396V570H464C456 573 451 582 451 597H346V570H366V420L340 440 325 419 393 362V300H430V330ZM468 403H505V519H468ZM417 449H454V519H417ZM418 532H497L488 550H433C425 550 418 544 418 536ZM511 533 536 580H549C555 580 559 585 559 591V597H464V591C464 585 468 580 474 580H488Z";
const BLUE =
    "M621 293H658V394L621 433ZM570 332H607V449L589 469 570 454ZM519 367H556V445L519 482ZM671 398 699 420 684 440 658 420V570H678V597H573C573 582 568 573 560 570H621V476L607 490V519H570V493L556 481V519H519V501L556 462 590 487ZM528 532H607V536C607 544 601 550 593 550H537Z";

export default function Logo({ size = 26 }) {
    return (
        <svg className="logo" viewBox="312 229 400 400" width={size} height={size} aria-hidden="true">
            <path fill="currentColor" d={INK} />
            <path fill="var(--logo, var(--accent))" d={BLUE} />
        </svg>
    );
}
