#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

@interface Game : UIViewController
@end
@implementation Game
- (BOOL)prefersHomeIndicatorAutoHidden { return YES; }
- (BOOL)prefersStatusBarHidden { return YES; }
- (void)loadView {
    WKWebView *web = [[WKWebView alloc] initWithFrame:CGRectZero];
    web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    web.scrollView.scrollEnabled = NO;
    self.view = web;
    NSURL *page = [NSBundle.mainBundle URLForResource:@"phone" withExtension:@"html"];
    [web loadFileURL:page allowingReadAccessToURL:page];
#if DEBUG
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
@property(strong, nonatomic) UIWindow *window;
@end
@implementation App
- (BOOL)application:(UIApplication *)app didFinishLaunchingWithOptions:(NSDictionary *)options {
    self.window = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds];
    self.window.rootViewController = [Game new];
    [self.window makeKeyAndVisible];
    return YES;
}
@end
int main(int argc, char **argv) {
    @autoreleasepool { return UIApplicationMain(argc, argv, nil, NSStringFromClass(App.class)); }
}
