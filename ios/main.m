#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

@interface TouchFeedback : NSObject <WKScriptMessageHandler>
@property(nonatomic,strong) UIImpactFeedbackGenerator *impact;
@end
@implementation TouchFeedback
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.isMainFrame || ![message.body isEqual:@"press"]) return;
    if (!self.impact) self.impact = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleMedium];
    [self.impact impactOccurred];
    [self.impact prepare];
}
@end

@interface Game : UIViewController
@end
@implementation Game
- (BOOL)prefersHomeIndicatorAutoHidden { return YES; }
- (BOOL)prefersStatusBarHidden { return YES; }
- (void)loadView {
    WKWebView *web = [[WKWebView alloc] initWithFrame:CGRectZero];
    [web.configuration.userContentController addScriptMessageHandler:[TouchFeedback new] name:@"feedback"];
    web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    web.scrollView.scrollEnabled = NO;
    self.view = web;
    NSURL *page = [NSBundle.mainBundle URLForResource:@"phone" withExtension:@"html"];
    [web loadFileURL:page allowingReadAccessToURL:page];
#if DEBUG
    for (int second = 2; second <= 8; second++) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, second * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
            [web evaluateJavaScript:@"document.querySelector('#phone')?.shadowRoot?.querySelector('.read')?.innerText"
                  completionHandler:^(id result, NSError *error) {
                fprintf(stderr, "Tramped HUD %s\n", [[result ?: error description] UTF8String] ?: "waiting");
            }];
        });
    }
    NSURL *preview = [[NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject URLByAppendingPathComponent:@"preview.html"];
    __block NSDate *last = [NSDate date];
    [NSTimer scheduledTimerWithTimeInterval:1 repeats:YES block:^(NSTimer *timer) {
        NSDate *changed = nil;
        [preview getResourceValue:&changed forKey:NSURLContentModificationDateKey error:nil];
        if ([changed compare:last] == NSOrderedDescending) {
            last = changed;
            [web loadFileURL:preview allowingReadAccessToURL:preview];
        }
    }];
#endif
}
@end

@interface App : UIResponder <UIApplicationDelegate>
@end
@implementation App
@end

@interface GameScene : UIResponder <UIWindowSceneDelegate>
@property(strong, nonatomic) UIWindow *window;
@end
@implementation GameScene
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = [Game new];
    [self.window makeKeyAndVisible];
}
@end
int main(int argc, char **argv) {
    @autoreleasepool { return UIApplicationMain(argc, argv, nil, NSStringFromClass(App.class)); }
}
